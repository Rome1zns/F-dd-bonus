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

const TEST_PHONE_RAW = "87041234567";
const TEST_PHONE_NORMALIZED = "+77041234567";

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестового клиента и его заказы перед началом тестов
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

describe.skipIf(!E2E_ENABLED)("POS Order Idempotency (Task 8)", () => {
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

  it("Test 1: sequential duplicate commits return identical cached response and mutate balance exactly once", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем баланс 10 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 10_000, lifetimePoints: 10_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    const receiptId = `1C-DUP-SEQ-${Date.now()}`;
    const commitPayload = {
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 10_000,
      discountCents: 3_000, // списание 3 000, доплата 7 000, кешбэк 3% = 210 -> новый баланс 7 210
      items: [
        {
          name: "Ингалятор компрессорный Microlife NEB 200",
          quantity: 1,
          priceCents: 10_000,
        },
      ],
    };

    // 1-й вызов: первичное проведение чека
    const firstRes = await client.pos.commit(commitPayload);
    expect(firstRes.orderId).toBeDefined();
    expect(firstRes.customer.id).toBe(customerId);
    expect(firstRes.loyalty.balanceBefore).toBe(10_000);
    expect(firstRes.loyalty.pointsDebited).toBe(3_000);
    expect(firstRes.loyalty.pointsEarned).toBe(210);
    expect(firstRes.loyalty.balanceAfter).toBe(7_210);

    // Проверяем баланс в БД
    const [memberAfterFirst] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfterFirst?.balance).toBe(7_210);

    // 2-й вызов: повторный запрос с тем же receiptId (сетевой ретрай 1С)
    const secondRes = await client.pos.commit(commitPayload);
    expect(secondRes.orderId).toBe(firstRes.orderId);
    expect(secondRes.receiptId).toBe(receiptId);
    expect(secondRes.loyalty.balanceBefore).toBe(10_000);
    expect(secondRes.loyalty.balanceAfter).toBe(7_210);
    expect(secondRes.loyalty.pointsDebited).toBe(3_000);
    expect(secondRes.loyalty.pointsEarned).toBe(210);
    expect(secondRes.order.payableAmountCents).toBe(7_000);

    // Баланс в БД НЕ должен измениться повторно
    const [memberAfterSecond] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfterSecond?.balance).toBe(7_210);

    // Количество проводок в loyalty_transaction по этому чеку ровно 2 (1 REDEEM, 1 EARN)
    const txs = await db
      .select()
      .from(schema.loyaltyTransaction)
      .where(eq(schema.loyaltyTransaction.eventId, receiptId));
    expect(txs).toHaveLength(2);

    // Количество заказов в order ровно 1
    const orders = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(orders).toHaveLength(1);
  });

  it("Test 2: 10 repeated duplicate requests in a row mutate balance exactly once", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    const receiptId = `1C-DUP-10X-${Date.now()}`;
    const commitPayload = {
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 4_000,
      discountCents: 1_000,
    };

    // Читаем текущий баланс до начала
    const [memberBefore] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    if (!memberBefore) throw new Error("memberBefore not found");
    const initialBalance = memberBefore.balance;

    // Ожидаемый результат:
    // списание 1 000, доплата 3 000, кешбэк 3% = 90
    // итоговое изменение баланса = -1000 + 90 = -910
    const expectedBalance = initialBalance - 1000 + 90;

    let initialOrderId = "";

    // Отправляем 10 запросов подряд
    for (let i = 0; i < 10; i++) {
      const res = await client.pos.commit(commitPayload);
      if (i === 0) {
        initialOrderId = res.orderId;
        expect(res.loyalty.pointsDebited).toBe(1000);
        expect(res.loyalty.pointsEarned).toBe(90);
        expect(res.loyalty.balanceAfter).toBe(expectedBalance);
      } else {
        expect(res.orderId).toBe(initialOrderId);
        expect(res.loyalty.balanceAfter).toBe(expectedBalance);
      }
    }

    // Проверяем, что в БД баланс изменился ровно на одну операцию
    const [memberAfter] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfter?.balance).toBe(expectedBalance);

    // Заказ в БД существует ровно в одном экземпляре
    const orders = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(orders).toHaveLength(1);
  });

  it("Test 3: parallel duplicate requests (concurrency race test) return identical orderId and deduct points once", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    const receiptId = `1C-DUP-RACE-${Date.now()}`;
    const commitPayload = {
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 5_000,
      discountCents: 1_000,
    };

    const [memberBefore] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    if (!memberBefore) throw new Error("memberBefore not found");
    const startBalance = memberBefore.balance;

    // Запускаем 3 параллельных запроса с одним и тем же receiptId
    const results = await Promise.all([
      client.pos.commit(commitPayload),
      client.pos.commit(commitPayload),
      client.pos.commit(commitPayload),
    ]);

    // Все 3 запроса должны завершиться успешно и вернуть одинаковый orderId
    const firstResult = results[0];
    if (!firstResult) throw new Error("no results returned");
    const firstOrderId = firstResult.orderId;
    for (const r of results) {
      expect(r.orderId).toBe(firstOrderId);
      expect(r.receiptId).toBe(receiptId);
      expect(r.loyalty.pointsDebited).toBe(1000);
      expect(r.loyalty.pointsEarned).toBe(120); // Math.round(4000 * 0.03) = 120
      expect(r.loyalty.balanceAfter).toBe(startBalance - 1000 + 120);
    }

    // В базе данных баланс уменьшился ровно один раз
    const [memberAfter] = await db
      .select()
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId));
    expect(memberAfter?.balance).toBe(startBalance - 1000 + 120);

    // В таблице заказов ровно 1 запись
    const savedOrders = await db
      .select()
      .from(schema.order)
      .where(eq(schema.order.externalId, receiptId));
    expect(savedOrders).toHaveLength(1);
  });

  it("Test 4: duplicate raw HTTP request with x-api-key returns 200 OK with cached response", async () => {
    if (!token) throw new Error("setup failed");
    const currentToken = token;

    const receiptId = `1C-DUP-HTTP-${Date.now()}`;
    const payload = JSON.stringify({
      receiptId,
      phone: TEST_PHONE_RAW,
      totalAmountCents: 8_000,
      discountCents: 500,
    });

    const sendRequest = () =>
      rawRequest(
        new Request("http://test.local/api/v1/pos/orders/commit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": currentToken,
          },
          body: payload,
        }),
      );

    const res1 = await sendRequest();
    expect(res1.status).toBe(200);
    const json1 = await res1.json();

    const res2 = await sendRequest();
    expect(res2.status).toBe(200);
    const json2 = await res2.json();

    expect(json2.orderId).toBe(json1.orderId);
    expect(json2.receiptId).toBe(receiptId);
    expect(json2.loyalty.balanceAfter).toBe(json1.loyalty.balanceAfter);
    expect(json2.loyalty.pointsDebited).toBe(500);
  });
});
