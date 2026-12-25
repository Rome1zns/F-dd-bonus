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

const TEST_PHONE_RAW = "87021234567";
const TEST_PHONE_NORMALIZED = "+77021234567";
const TEST_PHONE_FORMATTED = "+7 (702) 123-45-67";
const TEST_PHONE_NEW = "+77099999999";

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестовых клиентов перед началом тестов
  await db
    .delete(schema.customer)
    .where(eq(schema.customer.phone, TEST_PHONE_NORMALIZED));
  await db
    .delete(schema.customer)
    .where(eq(schema.customer.phone, TEST_PHONE_NEW));
}, 30_000);

afterAll(async () => {
  if (db) {
    await db
      .delete(schema.customer)
      .where(eq(schema.customer.phone, TEST_PHONE_NORMALIZED));
    await db
      .delete(schema.customer)
      .where(eq(schema.customer.phone, TEST_PHONE_NEW));
    if (prefix) await deleteTestKey(db, prefix);
  }
});

describe.skipIf(!E2E_ENABLED)("POS Order Calculate (/calculate)", () => {
  let customerId: string;
  let memberId: string;

  beforeAll(async () => {
    if (!token || !db) return;
    const client = makeClient(token);

    // Регистрируем клиента через lookup для подготовки данных
    const lookupRes = await client.pos.lookup({ phone: TEST_PHONE_RAW });
    customerId = lookupRes.customer.id;
    memberId = lookupRes.loyalty.memberId;
  });

  it("Test 1: standard receipt calculation with partial bonus deduction (verifies payableAmountCents and projectedCashbackCents)", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Устанавливаем клиенту баланс 5 000 KZT (500 000 тиын) и статус не заморожен
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 500_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    // Чек на 10 000 KZT (1 000 000 тиын), запрос списания 2 000 KZT (200 000 тиын)
    const result = await client.pos.calculate({
      phone: TEST_PHONE_FORMATTED,
      totalAmountCents: 1_000_000,
      requestedDiscountCents: 200_000,
    });

    expect(result.customer.id).toBe(customerId);
    expect(result.customer.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(result.loyalty.memberId).toBe(memberId);
    expect(result.loyalty.balance).toBe(500_000);
    expect(result.loyalty.isFrozen).toBe(false);

    // Максимально доступная скидка (50% от 10 000 KZT = 5 000 KZT, баланс 5 000 KZT -> 5 000 KZT)
    expect(result.order.totalAmountCents).toBe(1_000_000);
    expect(result.order.maxDiscountCents).toBe(500_000);
    // Примененная скидка равна запрошенной (2 000 KZT)
    expect(result.order.appliedDiscountCents).toBe(200_000);
    // Доплата деньгами: 10 000 - 2 000 = 8 000 KZT (800 000 тиын)
    expect(result.order.payableAmountCents).toBe(800_000);
    // Ставка кешбэка 3%
    expect(result.order.cashbackRate).toBe(0.03);
    // Начисление кешбэка: Math.round(800 000 * 0.03) = 24 000 тиын (240 KZT)
    expect(result.order.projectedCashbackCents).toBe(24_000);
  });

  it("Test 2: limits discount to 50% of receipt when requesting more (e.g. total 10 000 KZT, balance 8 000 KZT, requested 8 000 KZT -> applied 5 000 KZT)", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Баланс 8 000 KZT (800 000 тиын)
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 800_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    // Чек 10 000 KZT, запрошено списание 8 000 KZT
    const result = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1_000_000,
      requestedDiscountCents: 800_000,
    });

    // 50% лимит от 1 000 000 = 500 000 тиын (5 000 KZT)
    expect(result.order.maxDiscountCents).toBe(500_000);
    expect(result.order.appliedDiscountCents).toBe(500_000);
    // Доплата деньгами 5 000 KZT
    expect(result.order.payableAmountCents).toBe(500_000);
    // Кешбэк: Math.round(500 000 * 0.03) = 15 000 тиын (150 KZT)
    expect(result.order.projectedCashbackCents).toBe(15_000);
  });

  it("Test 3: frozen card (isFrozen = true) results in appliedDiscountCents = 0 and maxDiscountCents = 0", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Замораживаем карту клиента с балансом 5 000 KZT
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 500_000, isFrozen: true })
      .where(eq(schema.loyaltyMember.id, memberId));

    const result = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1_000_000,
      requestedDiscountCents: 200_000,
    });

    expect(result.loyalty.isFrozen).toBe(true);
    expect(result.order.maxDiscountCents).toBe(0);
    expect(result.order.appliedDiscountCents).toBe(0);
    // Вся сумма идет к оплате деньгами
    expect(result.order.payableAmountCents).toBe(1_000_000);
    // Кешбэк начисляется со всей суммы деньгами: Math.round(1 000 000 * 0.03) = 30 000 тиын (300 KZT)
    expect(result.order.projectedCashbackCents).toBe(30_000);
  });

  it("Test 4: mathematical rounding of cashback (Math.round) to integer on odd and decimal amounts", async () => {
    if (!token || !db) throw new Error("setup failed");
    const client = makeClient(token);

    // Размораживаем карту
    await db
      .update(schema.loyaltyMember)
      .set({ balance: 100_000, isFrozen: false })
      .where(eq(schema.loyaltyMember.id, memberId));

    // Вариант A: Сумма 1235 тиын, без списания бонусов.
    // 1235 * 0.03 = 37.05 -> округление Math.round(37.05) = 37
    const resA = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1235,
      requestedDiscountCents: 0,
    });
    expect(resA.order.payableAmountCents).toBe(1235);
    expect(resA.order.projectedCashbackCents).toBe(37);

    // Вариант B: Сумма 1250 тиын, без списания бонусов.
    // 1250 * 0.03 = 37.5 -> округление Math.round(37.5) = 38
    const resB = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1250,
      requestedDiscountCents: 0,
    });
    expect(resB.order.payableAmountCents).toBe(1250);
    expect(resB.order.projectedCashbackCents).toBe(38);

    // Вариант C: Сумма 1270 тиын, без списания бонусов.
    // 1270 * 0.03 = 38.1 -> округление Math.round(38.1) = 38
    const resC = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1270,
      requestedDiscountCents: 0,
    });
    expect(resC.order.payableAmountCents).toBe(1270);
    expect(resC.order.projectedCashbackCents).toBe(38);

    // Вариант D: Сумма 1111 тиын, списание 100 тиын.
    // Оплата деньгами = 1011 тиын.
    // 1011 * 0.03 = 30.33 -> Math.round(30.33) = 30
    const resD = await client.pos.calculate({
      phone: TEST_PHONE_RAW,
      totalAmountCents: 1111,
      requestedDiscountCents: 100,
    });
    expect(resD.order.payableAmountCents).toBe(1011);
    expect(resD.order.projectedCashbackCents).toBe(30);
  });

  it("Test 5: auto-registers new customer on calculate if not registered yet (balance: 0, appliedDiscount: 0, calculates projected cashback)", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    const res = await client.pos.calculate({
      phone: TEST_PHONE_NEW,
      totalAmountCents: 5000,
      requestedDiscountCents: 1000,
    });

    expect(res.customer.phone).toBe(TEST_PHONE_NEW);
    expect(res.customer.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(res.loyalty.balance).toBe(0);
    expect(res.loyalty.isFrozen).toBe(false);
    expect(res.order.maxDiscountCents).toBe(0);
    expect(res.order.appliedDiscountCents).toBe(0);
    expect(res.order.payableAmountCents).toBe(5000);
    expect(res.order.projectedCashbackCents).toBe(150); // Math.round(5000 * 0.03) = 150
  });

  it("Test 6: throws BAD_REQUEST on invalid phone number", async () => {
    if (!token) throw new Error("setup failed");
    const client = makeClient(token);

    await expect(
      client.pos.calculate({
        phone: "invalid-number",
        totalAmountCents: 5000,
        requestedDiscountCents: 0,
      }),
    ).rejects.toThrow(/Invalid Kazakhstan phone number format/i);
  });

  it("Test 7: calculates successfully via raw HTTP request with x-api-key header (1C POS integration)", async () => {
    if (!token) throw new Error("setup failed");

    const res = await rawRequest(
      new Request("http://test.local/api/v1/pos/orders/calculate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": token,
        },
        body: JSON.stringify({
          phone: TEST_PHONE_RAW,
          totalAmountCents: 10_000,
          requestedDiscountCents: 1_000,
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.customer.id).toBe(customerId);
    expect(json.order.totalAmountCents).toBe(10_000);
    expect(json.order.appliedDiscountCents).toBe(1_000);
    expect(json.order.payableAmountCents).toBe(9_000);
    expect(json.order.projectedCashbackCents).toBe(270);
  });
});
