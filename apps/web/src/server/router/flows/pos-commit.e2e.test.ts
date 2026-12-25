import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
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

const TEST_PHONE_RAW = "87031234567";
const TEST_PHONE_NORMALIZED = "+77031234567";

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестового клиента и его заказы перед началом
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
    if (prefix) await deleteTestKey(db, prefix);
  }
});

describe.skipIf(!E2E_ENABLED)("POS Order Commit (/commit)", () => {
  let customerId: string;
  let memberId: string;

  beforeAll(async () => {
    if (!token || !db) return;
    const client = makeClient(token);

    // Регистрируем клиента через lookup
    const lookupRes = await client.pos.lookup({ phone: TEST_PHONE_RAW });
    customerId = lookupRes.customer.id;
    memberId = lookupRes.loyalty.memberId;
  });

  it("Test 1: commits receipt atomically (deducts discount, earns cashback, updates balance in DB)", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 5 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 5000, lifetimePoints: 5000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-REC-001-${Date.now()}`;

    // Чек 10 000 KZT, списание 2 000 KZT (доплата деньгами 8 000 KZT, кешбэк 3% = 240 KZT)
    const commitRes = await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 10_000,
      discountCents: 2_000,
      items: [
        {
          sku: "OMR-01",
          name: "Тонометр Omron M2 Basic",
          quantity: 1,
          priceCents: 10_000,
        },
      ],
      cashierNote: "Касса 1, чек 101",
    });

    expect(commitRes.receiptId).toBe(receiptId);
    expect(commitRes.customer.id).toBe(customerId);
    expect(commitRes.customer.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(commitRes.loyalty.memberId).toBe(memberId);
    expect(commitRes.loyalty.balanceBefore).toBe(5000);
    expect(commitRes.loyalty.pointsDebited).toBe(2000);
    expect(commitRes.loyalty.pointsEarned).toBe(240); // Math.round(8000 * 0.03)
    expect(commitRes.loyalty.balanceAfter).toBe(3240); // 5000 - 2000 + 240

    expect(commitRes.order.totalAmountCents).toBe(10_000);
    expect(commitRes.order.discountCents).toBe(2000);
    expect(commitRes.order.payableAmountCents).toBe(8000);
    expect(commitRes.order.cashbackRate).toBe(0.03);

    // Проверяем обновленный баланс в БД
    const [updatedMember] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(updatedMember).toBeDefined();
    if (!updatedMember) throw new Error("member not found");
    expect(updatedMember.balance).toBe(3240);

    // Проверяем запись заказа в БД
    const [savedOrder] = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(savedOrder).toBeDefined();
    if (!savedOrder) throw new Error("order not found");
    expect(savedOrder.amount).toBe(10_000);
    expect(savedOrder.discountAmount).toBe(2000);
    expect(savedOrder.status).toBe("PAID");

    // Проверяем записи проводок лояльности
    const txs = await db
      .select()
      .from(schema.loyaltyTransaction)
      .where(eq(schema.loyaltyTransaction.eventId, receiptId));
    expect(txs).toHaveLength(2);

    const redeemTx = txs.find((t) => t.reason === "REDEEM");
    expect(redeemTx).toBeDefined();
    expect(redeemTx?.delta).toBe(-2000);

    const earnTx = txs.find((t) => t.reason === "EARN");
    expect(earnTx).toBeDefined();
    expect(earnTx?.delta).toBe(240);
  });

  it("Test 2: rejects commit when discount exceeds available bonus balance", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    // Баланс сейчас 3 240 KZT, запрашиваем списание 4 000 KZT
    await expect(
      client.pos.commit({
        receiptId: `1C-REC-002-${Date.now()}`,
        phone: TEST_PHONE_RAW,
        totalAmountCents: 10_000,
        discountCents: 4_000,
      }),
    ).rejects.toThrow(/Insufficient bonus balance/i);
  });

  it("Test 3: rejects commit when discount exceeds maximum allowed 50% limit", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Чек 2 000 KZT (максимум 50% = 1 000 KZT), запрашиваем списание 1 500 KZT
    await expect(
      client.pos.commit({
        receiptId: `1C-REC-003-${Date.now()}`,
        phone: TEST_PHONE_RAW,
        totalAmountCents: 2_000,
        discountCents: 1_500,
      }),
    ).rejects.toThrow(/Discount exceeds maximum allowed 50% limit/i);
  });

  it("Test 4: rejects commit when customer card is frozen", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Замораживаем карту
    await db
      .update(schema.loyaltyMember)
      .set({ isFrozen: true })
      .where(eq(schema.loyaltyMember.id, memberId));

    await expect(
      client.pos.commit({
        receiptId: `1C-REC-004-${Date.now()}`,
        phone: TEST_PHONE_RAW,
        totalAmountCents: 4_000,
        discountCents: 1_000,
      }),
    ).rejects.toThrow(/Member card is frozen; cannot redeem bonus points/i);

    // Возвращаем статус
    await db
      .update(schema.loyaltyMember)
      .set({ isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));
  });

  it("Test 5: commits receipt with 0 discount (pure cashback accrual)", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 1 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 1000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-REC-005-${Date.now()}`;

    // Чек 5 000 KZT без списания -> кешбэк 3% = 150 KZT
    const commitRes = await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 5_000,
      discountCents: 0,
    });

    expect(commitRes.loyalty.balanceBefore).toBe(1000);
    expect(commitRes.loyalty.pointsDebited).toBe(0);
    expect(commitRes.loyalty.pointsEarned).toBe(150);
    expect(commitRes.loyalty.balanceAfter).toBe(1150);
  });

  it("Test 6: commits receipt successfully via raw HTTP with x-api-key header (1C POS integration)", async () => {
    if (!token) throw new Error("setup failed");

    const receiptId = `1C-REC-RAW-${Date.now()}`;

    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/orders/commit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({
          receiptId,
          phone: TEST_PHONE_RAW,
          totalAmountCents: 6_000,
          discountCents: 500,
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.receiptId).toBe(receiptId);
    expect(json.customer.id).toBe(customerId);
    expect(json.order.payableAmountCents).toBe(5500);
    expect(json.loyalty.pointsDebited).toBe(500);
    // Кешбэк: Math.round(5500 * 0.03) = 165
    expect(json.loyalty.pointsEarned).toBe(165);
  });

  it("Test 7: throws BAD_REQUEST on invalid phone format", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    await expect(
      client.pos.commit({
        receiptId: `1C-REC-ERR-${Date.now()}`,
        phone: "invalid-number",
        totalAmountCents: 5_000,
        discountCents: 500,
      }),
    ).rejects.toThrow(/Invalid Kazakhstan phone number format/i);
  });
});
