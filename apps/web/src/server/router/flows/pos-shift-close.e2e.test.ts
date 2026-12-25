import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import {
  E2E_ENABLED,
  TEST_DB_URL,
  deleteTestKey,
  getTestDb,
  makeClient,
  mintTestKey,
  rawRequest,
} from "./_helpers";

let db: Db | undefined;
let token: string | undefined;
let prefix: string | undefined;

const TEST_PHONE_RAW = "87037778899";
const TEST_PHONE_NORMALIZED = "+77037778899";
const TEST_SHIFT_NUMBERS = [1001, 1002, 1003, 1004, 1005];

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестового клиента, заказы и старые записи сверки для тестовых смен
  const existingCustomer = await db.query.customer.findFirst({
    where: eq(schema.customer.phone, TEST_PHONE_NORMALIZED),
  });
  if (existingCustomer) {
    await db
      .delete(schema.order)
      .where(eq(schema.order.customerId, existingCustomer.id));
    await db
      .delete(schema.customer)
      .where(eq(schema.customer.id, existingCustomer.id));
  }

  await db
    .delete(schema.posShiftReconciliation)
    .where(inArray(schema.posShiftReconciliation.shiftNumber, TEST_SHIFT_NUMBERS));
}, 30_000);

afterAll(async () => {
  if (db) {
    const existingCustomer = await db.query.customer.findFirst({
      where: eq(schema.customer.phone, TEST_PHONE_NORMALIZED),
    });
    if (existingCustomer) {
      await db
        .delete(schema.order)
        .where(eq(schema.order.customerId, existingCustomer.id));
      await db
        .delete(schema.customer)
        .where(eq(schema.customer.id, existingCustomer.id));
    }

    await db
      .delete(schema.posShiftReconciliation)
      .where(inArray(schema.posShiftReconciliation.shiftNumber, TEST_SHIFT_NUMBERS));

    if (prefix) await deleteTestKey(db, prefix);
  }
});

describe.skipIf(!E2E_ENABLED)("POS Shift Close & Reconciliation (/pos/shifts/close)", () => {
  let memberId: string;

  beforeAll(async () => {
    if (!token || !db) return;
    const client = makeClient(token);

    // Регистрируем клиента через lookup
    const lookupRes = await client.pos.lookup({ phone: TEST_PHONE_RAW });
    memberId = lookupRes.loyalty.memberId;
  });

  it("Test 1: Successful shift close with status MATCHED when 1C Z-report discounts match DB receipts", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 10 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 10_000, lifetimePoints: 10_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const shiftNumber = 1001;
    const receiptId = `1C-REC-SHIFT1-${Date.now()}`;
    const openedAt = new Date(Date.now() - 3600 * 1000); // 1 час назад

    // Создаем чек смены: сумма 10 000 KZT, списание 2 000 KZT, кешбэк 3% от 8 000 = 240 KZT
    const commitRes = await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 10_000,
      discountCents: 2_000,
      shiftNumber,
      items: [
        {
          sku: "OMR-01",
          name: "Тонометр Omron M2 Basic",
          quantity: 1,
          priceCents: 10_000,
        },
      ],
      cashierNote: "Касса 1, чек смены 1001",
    });

    expect(commitRes.loyalty.pointsDebited).toBe(2_000);
    expect(commitRes.loyalty.pointsEarned).toBe(240);

    const closedAt = new Date();

    // Закрываем смену и сверяем Z-отчет 1С
    const shiftCloseRes = await client.pos.shiftClose({
      shiftNumber,
      openedAt,
      closedAt,
      oneCDiscountCents: 2_000,
      oneCTotalSalesCents: 10_000,
      oneCReceiptsCount: 1,
      cashierNote: "Z-отчет смены 1001 сошелся без замечаний",
    });

    // Проверяем ответ API
    expect(shiftCloseRes.status).toBe("MATCHED");
    expect(shiftCloseRes.shiftNumber).toBe(shiftNumber);
    expect(shiftCloseRes.summary.totalSalesCents).toBe(10_000);
    expect(shiftCloseRes.summary.totalDiscountPointsCents).toBe(2_000);
    expect(shiftCloseRes.summary.oneCDiscountCents).toBe(2_000);
    expect(shiftCloseRes.summary.discountDiscrepancyCents).toBe(0);
    expect(shiftCloseRes.summary.receiptsCount).toBe(1);
    expect(shiftCloseRes.summary.totalEarnedPointsCents).toBe(240);
    expect(shiftCloseRes.message).toContain("сошлась без расхождений");

    // Проверяем сохранение в pos_shift_reconciliation
    const [reconciliationInDb] = await db
      .select()
      .from(schema.posShiftReconciliation)
      .where(eq(schema.posShiftReconciliation.id, shiftCloseRes.reconciliationId));

    expect(reconciliationInDb).toBeDefined();
    expect(reconciliationInDb?.status).toBe("MATCHED");
    expect(reconciliationInDb?.shiftNumber).toBe(shiftNumber);
    expect(reconciliationInDb?.totalSalesCents).toBe(10_000);
    expect(reconciliationInDb?.totalDiscountPointsCents).toBe(2_000);
    expect(reconciliationInDb?.totalEarnedPointsCents).toBe(240);
    expect(reconciliationInDb?.oneCDiscountCents).toBe(2_000);
    expect(reconciliationInDb?.receiptsCount).toBe(1);
    expect(reconciliationInDb?.notes).toContain("сошлась без расхождений");
  });

  it("Test 2: Records DISCREPANCY status when 1C Z-report discount differs from DB receipts", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 10 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 10_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const shiftNumber = 1002;
    const receiptId = `1C-REC-SHIFT2-${Date.now()}`;
    const openedAt = new Date();

    // В базе чек со скидкой 3 000 KZT
    await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 15_000,
      discountCents: 3_000,
      shiftNumber,
      cashierNote: "Касса 1, чек смены 1002",
    });

    const closedAt = new Date();

    // 1С передает сумму скидки 2 500 KZT (разница 500 KZT)
    const shiftCloseRes = await client.pos.shiftClose({
      shiftNumber,
      openedAt,
      closedAt,
      oneCDiscountCents: 2_500,
      oneCTotalSalesCents: 15_000,
      oneCReceiptsCount: 1,
      cashierNote: "Z-отчет смены 1002 с расхождением",
    });

    expect(shiftCloseRes.status).toBe("DISCREPANCY");
    expect(shiftCloseRes.shiftNumber).toBe(shiftNumber);
    expect(shiftCloseRes.summary.totalDiscountPointsCents).toBe(3_000);
    expect(shiftCloseRes.summary.oneCDiscountCents).toBe(2_500);
    expect(shiftCloseRes.summary.discountDiscrepancyCents).toBe(500);
    expect(shiftCloseRes.message).toContain("Обнаружено расхождение");

    // Проверяем запись в БД
    const [reconciliationInDb] = await db
      .select()
      .from(schema.posShiftReconciliation)
      .where(eq(schema.posShiftReconciliation.id, shiftCloseRes.reconciliationId));

    expect(reconciliationInDb).toBeDefined();
    expect(reconciliationInDb?.status).toBe("DISCREPANCY");
    expect(reconciliationInDb?.totalDiscountPointsCents).toBe(3_000);
    expect(reconciliationInDb?.oneCDiscountCents).toBe(2_500);
    expect(reconciliationInDb?.notes).toContain("500");
  });

  it("Test 3: Multi-receipt shift aggregation and shift with zero discounts (cashback only)", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Подтест 3A: Смена с несколькими чеками
    const shiftNumberMulti = 1003;
    const openedAtMulti = new Date();

    await db
      .update(schema.loyaltyMember)
      .set({ balance: 10_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    // Чек 1: 6 000 KZT, скидка 1 000 KZT, доплата 5 000 KZT, кешбэк 3% = 150 KZT
    await client.pos.commit({
      receiptId: `1C-REC-MULTI-1-${Date.now()}`,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 6_000,
      discountCents: 1_000,
      shiftNumber: shiftNumberMulti,
    });

    // Чек 2: 8 000 KZT, скидка 2 000 KZT, доплата 6 000 KZT, кешбэк 3% = 180 KZT
    await client.pos.commit({
      receiptId: `1C-REC-MULTI-2-${Date.now()}`,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 8_000,
      discountCents: 2_000,
      shiftNumber: shiftNumberMulti,
    });

    const closedAtMulti = new Date();

    // Итого по чекам: totalSales = 14 000, discount = 3 000, earned = 330, receipts = 2
    const multiCloseRes = await client.pos.shiftClose({
      shiftNumber: shiftNumberMulti,
      openedAt: openedAtMulti,
      closedAt: closedAtMulti,
      oneCDiscountCents: 3_000,
      oneCTotalSalesCents: 14_000,
      oneCReceiptsCount: 2,
    });

    expect(multiCloseRes.status).toBe("MATCHED");
    expect(multiCloseRes.summary.receiptsCount).toBe(2);
    expect(multiCloseRes.summary.totalSalesCents).toBe(14_000);
    expect(multiCloseRes.summary.totalDiscountPointsCents).toBe(3_000);
    expect(multiCloseRes.summary.totalEarnedPointsCents).toBe(330);
    expect(multiCloseRes.summary.discountDiscrepancyCents).toBe(0);

    // Подтест 3B: Смена только с начислением кешбэка (скидка 0)
    const shiftNumberZero = 1004;
    const openedAtZero = new Date();

    // Чек без списания бонусов: 5 000 KZT, скидка 0, кешбэк 3% = 150 KZT
    await client.pos.commit({
      receiptId: `1C-REC-ZERO-${Date.now()}`,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 5_000,
      discountCents: 0,
      shiftNumber: shiftNumberZero,
    });

    const closedAtZero = new Date();

    const zeroCloseRes = await client.pos.shiftClose({
      shiftNumber: shiftNumberZero,
      openedAt: openedAtZero,
      closedAt: closedAtZero,
      oneCDiscountCents: 0,
      oneCTotalSalesCents: 5_000,
      oneCReceiptsCount: 1,
    });

    expect(zeroCloseRes.status).toBe("MATCHED");
    expect(zeroCloseRes.summary.totalDiscountPointsCents).toBe(0);
    expect(zeroCloseRes.summary.oneCDiscountCents).toBe(0);
    expect(zeroCloseRes.summary.discountDiscrepancyCents).toBe(0);
    expect(zeroCloseRes.summary.totalEarnedPointsCents).toBe(150);
  });

  it("Test 4: Direct HTTP POST request to /api/v1/pos/shifts/close with x-api-key header", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    await db
      .update(schema.loyaltyMember)
      .set({ balance: 10_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const shiftNumber = 1005;
    const openedAt = new Date();

    // Создаем чек: сумма 7 000 KZT, скидка 1 500 KZT
    await client.pos.commit({
      receiptId: `1C-REC-HTTP-${Date.now()}`,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 7_000,
      discountCents: 1_500,
      shiftNumber,
    });

    const closedAt = new Date();

    // Прямой HTTP запрос с заголовком x-api-key
    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/shifts/close", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({
          shiftNumber,
          openedAt: openedAt.toISOString(),
          closedAt: closedAt.toISOString(),
          oneCDiscountCents: 1_500,
          oneCTotalSalesCents: 7_000,
          oneCReceiptsCount: 1,
          cashierNote: "Закрытие смены 1005 через прямой HTTP вызов",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.status).toBe("MATCHED");
    expect(json.shiftNumber).toBe(shiftNumber);
    expect(json.summary.totalSalesCents).toBe(7_000);
    expect(json.summary.totalDiscountPointsCents).toBe(1_500);
    expect(json.summary.oneCDiscountCents).toBe(1_500);
    expect(json.summary.discountDiscrepancyCents).toBe(0);

    // Проверяем сохранение в базе данных
    const [reconciliationInDb] = await db
      .select()
      .from(schema.posShiftReconciliation)
      .where(eq(schema.posShiftReconciliation.id, json.reconciliationId));

    expect(reconciliationInDb).toBeDefined();
    expect(reconciliationInDb?.status).toBe("MATCHED");
    expect(reconciliationInDb?.shiftNumber).toBe(shiftNumber);
  });
});
