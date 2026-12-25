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

const TEST_PHONE_RAW = "87039876543";
const TEST_PHONE_NORMALIZED = "+77039876543";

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

describe.skipIf(!E2E_ENABLED)("POS Order Refund (/refund)", () => {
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

  it("Test 1: Full refund restores all redeemed points, revokes earned cashback, and sets order status to CANCELED", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем исходный баланс 5 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 5000, lifetimePoints: 5000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-REC-REF-FULL-${Date.now()}`;

    // 1. Создаем заказ: Чек 10 000 KZT, списание 2 000 KZT, доплата деньгами 8 000 KZT, кешбэк 3% = 240 KZT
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
      cashierNote: "Касса 1, продажа перед полным возвратом",
    });

    expect(commitRes.loyalty.balanceAfter).toBe(3240); // 5000 - 2000 + 240

    // 2. Выполняем полный возврат чека
    const refundReceiptId = `1C-REF-001-${Date.now()}`;
    const refundRes = await client.pos.refund({
      receiptId,
      refundReceiptId,
      returnAmountCents: 10_000,
      cashierNote: "Клиент вернул товар в фабричной упаковке",
    });

    // Проверяем ответ
    expect(refundRes.receiptId).toBe(receiptId);
    expect(refundRes.refundReceiptId).toBe(refundReceiptId);
    expect(refundRes.customer.id).toBe(customerId);
    expect(refundRes.loyalty.memberId).toBe(memberId);
    expect(refundRes.loyalty.balanceBefore).toBe(3240);
    expect(refundRes.loyalty.pointsRestored).toBe(2000);
    expect(refundRes.loyalty.pointsRevoked).toBe(240);
    expect(refundRes.loyalty.balanceAfter).toBe(5000); // 3240 + 2000 - 240 = 5000

    expect(refundRes.refund.returnAmountCents).toBe(10_000);
    expect(refundRes.refund.refundCashAmountCents).toBe(8000);
    expect(refundRes.refund.isFullRefund).toBe(true);
    expect(refundRes.refund.remainingOrderAmountCents).toBe(0);

    // Проверяем состояние в БД
    const [updatedMember] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(updatedMember).toBeDefined();
    expect(updatedMember?.balance).toBe(5000);

    const [updatedOrder] = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(updatedOrder).toBeDefined();
    expect(updatedOrder?.status).toBe("CANCELED");

    const meta = (updatedOrder?.metadata || {}) as Record<string, unknown>;
    expect(meta.isFullyRefunded).toBe(true);
    expect(meta.totalRefundedAmountCents).toBe(10_000);
    expect(meta.totalRestoredPoints).toBe(2000);
    expect(meta.totalRevokedPoints).toBe(240);

    // Проверяем проводки лояльности с признаком ROLLBACK
    const rollbackTxs = await db
      .select()
      .from(schema.loyaltyTransaction)
      .where(eq(schema.loyaltyTransaction.eventId, refundReceiptId));
    expect(rollbackTxs).toHaveLength(2);

    const restoreTx = rollbackTxs.find((t) => t.delta > 0);
    expect(restoreTx).toBeDefined();
    expect(restoreTx?.delta).toBe(2000);
    expect(restoreTx?.reason).toBe("ROLLBACK");

    const revokeTx = rollbackTxs.find((t) => t.delta < 0);
    expect(revokeTx).toBeDefined();
    expect(revokeTx?.delta).toBe(-240);
    expect(revokeTx?.reason).toBe("ROLLBACK");
  });

  it("Test 2: Partial refund of 1 item proportionally restores bonus discount and revokes cashback", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 5 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 5000, lifetimePoints: 5000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-REC-REF-PART-${Date.now()}`;

    // Чек на 2 позиции:
    // Позиция 1: 6 000 KZT
    // Позиция 2: 4 000 KZT
    // Итого 10 000 KZT, скидка 2 000 KZT (20%), к оплате 8 000 KZT, кешбэк 240 KZT
    await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 10_000,
      discountCents: 2_000,
      items: [
        {
          sku: "ITEM-01",
          name: "Тонометр",
          quantity: 1,
          priceCents: 6_000,
        },
        {
          sku: "ITEM-02",
          name: "Термометр",
          quantity: 1,
          priceCents: 4_000,
        },
      ],
    });

    // Частичный возврат позиции 2 на сумму 4 000 KZT (40% от чека)
    // Ожидаемые пропорции:
    // pointsRestored = Math.round(2000 * 0.4) = 800
    // cashbackToRevoke = Math.round(240 * 0.4) = 96
    // refundCashAmountCents = 4000 - 800 = 3200
    // balanceAfter = 3240 + 800 - 96 = 3944
    const refundReceiptId = `1C-REF-PART-001-${Date.now()}`;
    const partialRefundRes = await client.pos.refund({
      receiptId,
      refundReceiptId,
      items: [
        {
          sku: "ITEM-02",
          name: "Термометр",
          quantity: 1,
          priceCents: 4_000,
        },
      ],
    });

    expect(partialRefundRes.refund.returnAmountCents).toBe(4000);
    expect(partialRefundRes.loyalty.pointsRestored).toBe(800);
    expect(partialRefundRes.loyalty.pointsRevoked).toBe(96);
    expect(partialRefundRes.refund.refundCashAmountCents).toBe(3200);
    expect(partialRefundRes.refund.isFullRefund).toBe(false);
    expect(partialRefundRes.refund.remainingOrderAmountCents).toBe(6000);
    expect(partialRefundRes.loyalty.balanceAfter).toBe(3944);

    // Проверяем статус заказа в БД: заказ НЕ должен быть CANCELED
    const [orderInDb] = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(orderInDb?.status).toBe("PAID");

    const [memberInDb] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberInDb?.balance).toBe(3944);
  });

  it("Test 3: Idempotent refund returns previously recorded result without double balance adjustments", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 4 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 4000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-REC-IDEMP-${Date.now()}`;
    await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 5_000,
      discountCents: 1_000,
    });

    const refundReceiptId = `1C-REF-IDEMP-${Date.now()}`;

    // Первый вызов возврата
    const firstCall = await client.pos.refund({
      receiptId,
      refundReceiptId,
      returnAmountCents: 2_000,
    });

    const balanceAfterFirst = firstCall.loyalty.balanceAfter;

    // Проверяем баланс в БД
    const [memberAfterFirst] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfterFirst?.balance).toBe(balanceAfterFirst);

    // Второй (повторный) вызов возврата с тем же refundReceiptId
    const secondCall = await client.pos.refund({
      receiptId,
      refundReceiptId,
      returnAmountCents: 2_000,
    });

    expect(secondCall.refundReceiptId).toBe(refundReceiptId);
    expect(secondCall.loyalty.pointsRestored).toBe(firstCall.loyalty.pointsRestored);
    expect(secondCall.loyalty.pointsRevoked).toBe(firstCall.loyalty.pointsRevoked);
    expect(secondCall.loyalty.balanceAfter).toBe(balanceAfterFirst);

    // Проверяем, что баланс в БД НЕ изменился повторно
    const [memberAfterSecond] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfterSecond?.balance).toBe(balanceAfterFirst);

    // Проверяем, что нет дублирующих записей проводок
    const txs = await db
      .select()
      .from(schema.loyaltyTransaction)
      .where(eq(schema.loyaltyTransaction.eventId, refundReceiptId));
    expect(txs).toHaveLength(2);
  });

  it("Test 4: Guards reject refund exceeding remaining order amount and already canceled orders", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    const receiptId = `1C-REC-GUARD-${Date.now()}`;
    await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 3_000,
      discountCents: 500,
    });

    // 1. Попытка вернуть сумму больше чека (3 500 KZT при чеке 3 000 KZT)
    await expect(
      client.pos.refund({
        receiptId,
        refundReceiptId: `1C-REF-EXCEED-${Date.now()}`,
        returnAmountCents: 3_500,
      }),
    ).rejects.toThrow(/Return amount exceeds remaining order total/i);

    // 2. Возврат по несуществующему чеку
    await expect(
      client.pos.refund({
        receiptId: "NON-EXISTENT-RECEIPT-ID",
        refundReceiptId: `1C-REF-404-${Date.now()}`,
        returnAmountCents: 1_000,
      }),
    ).rejects.toThrow(/Order with specified receiptId not found/i);

    // 3. Выполняем полный возврат
    await client.pos.refund({
      receiptId,
      refundReceiptId: `1C-REF-FULL-GUARD-${Date.now()}`,
      returnAmountCents: 3_000,
    });

    // 4. Попытка повторного возврата по уже полностью возвращенному чеку
    await expect(
      client.pos.refund({
        receiptId,
        refundReceiptId: `1C-REF-AGAIN-${Date.now()}`,
        returnAmountCents: 1_000,
      }),
    ).rejects.toThrow(/Order has already been fully refunded/i);
  });

  it("Test 5: Processes refund successfully via raw HTTP with x-api-key header (1C POS integration)", async () => {
    if (!token) throw new Error("setup failed");

    const client = makeClient(token);
    const receiptId = `1C-REC-RAW-REF-${Date.now()}`;

    await client.pos.commit({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 8_000,
      discountCents: 1_000,
    });

    const refundReceiptId = `1C-REF-RAW-${Date.now()}`;

    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/orders/refund", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({
          receiptId,
          refundReceiptId,
          returnAmountCents: 8_000,
          cashierNote: "1С возврат через raw HTTP",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.refundReceiptId).toBe(refundReceiptId);
    expect(json.receiptId).toBe(receiptId);
    expect(json.refund.returnAmountCents).toBe(8000);
    expect(json.refund.isFullRefund).toBe(true);
    expect(json.loyalty.pointsRestored).toBe(1000);
    // Кешбэк был: Math.round(7000 * 0.03) = 210
    expect(json.loyalty.pointsRevoked).toBe(210);
  });
});
