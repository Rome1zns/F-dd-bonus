import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRouterClient } from "@orpc/server";
import { eq } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import { router } from "../index";
import { E2E_ENABLED, TEST_DB_URL, getTestDb, randomId } from "./_helpers";

// Нужна живая БД (TEST_DATABASE_URL); без неё тест пропускается.
// Чистая логика (корректировка, заморозка, разбор поиска) покрыта в
// packages/core/src/loyalty/customer-admin.test.ts.

function clientFor(role: "admin" | "member") {
  const request = new Request("http://localhost:3000/api/v1/customer-admin");
  return createRouterClient(router, {
    context: {
      request,
      headers: request.headers,
      trustedUser: {
        id: `usr_${role}_test`,
        email: `${role}@domdoctor.kz`,
        role,
        actorKind: "user",
        scopes: ["*"],
        rateLimitRps: null,
      },
    },
  });
}

describe.skipIf(!E2E_ENABLED)("customerAdmin", () => {
  let db: Db;
  let campaignId = "";
  let customerId = "";
  let memberId = "";
  // Уникальный «хвост» телефона, чтобы не пересечься с другими данными.
  const tail = String(Date.now()).slice(-7);
  const phone = `+7770${tail}`;

  beforeAll(async () => {
    if (!TEST_DB_URL) return;
    ({ db } = await getTestDb(TEST_DB_URL));
    const [camp] = await db
      .insert(schema.campaign)
      .values({
        name: randomId("ca-test"),
        type: "LOYALTY_PROGRAM",
        status: "active",
        currency: "KZT",
        timezone: "Asia/Almaty",
      })
      .returning();
    if (!camp) throw new Error("campaign setup failed");
    campaignId = camp.id;
    const [prog] = await db
      .insert(schema.loyaltyProgram)
      .values({ campaignId, metadata: {} })
      .returning();
    if (!prog) throw new Error("program setup failed");
    const [cust] = await db
      .insert(schema.customer)
      .values({ name: "Тест Клиент", phone })
      .returning();
    if (!cust) throw new Error("customer setup failed");
    customerId = cust.id;
    const [mem] = await db
      .insert(schema.loyaltyMember)
      .values({ customerId, programId: prog.id, balance: 1000, lifetimePoints: 1000 })
      .returning();
    if (!mem) throw new Error("member setup failed");
    memberId = mem.id;
  }, 30_000);

  afterAll(async () => {
    if (!E2E_ENABLED || !customerId) return;
    await db.delete(schema.customer).where(eq(schema.customer.id, customerId));
    await db.delete(schema.campaign).where(eq(schema.campaign.id, campaignId));
  });

  it("поиск по подстроке телефона (с форматированием) находит клиента", async () => {
    const owner = clientFor("admin");
    const q = `7770 ${tail.slice(2, 6)}`;
    const res = await owner.customerAdmin.list({ search: q, page: 1, limit: 20 });
    const found = res.items.find((i) => i.customerId === customerId);
    expect(found).toBeDefined();
    expect(found?.balance).toBe(1000);
    expect(found?.memberId).toBe(memberId);
    expect(res.total).toBeGreaterThanOrEqual(1);
  });

  it("заморозка и разморозка", async () => {
    const owner = clientFor("admin");
    expect(await owner.customerAdmin.setFrozen({ memberId, frozen: true })).toEqual({
      memberId,
      isFrozen: true,
    });
    const d1 = await owner.customerAdmin.detail({ customerId });
    expect(d1.customer.isFrozen).toBe(true);
    await owner.customerAdmin.setFrozen({ memberId, frozen: false });
    const d2 = await owner.customerAdmin.detail({ customerId });
    expect(d2.customer.isFrozen).toBe(false);
  });

  it("корректировка сохраняет adjustment_reason и note", async () => {
    const owner = clientFor("admin");
    const res = await owner.customerAdmin.adjust({
      memberId,
      delta: -200,
      reason: "CASHIER_ERROR",
      comment: "ошибка кассира",
    });
    expect(res.balance).toBe(800);
    const [row] = await db
      .select()
      .from(schema.loyaltyTransaction)
      .where(eq(schema.loyaltyTransaction.id, res.transactionId));
    expect(row?.adjustmentReason).toBe("CASHIER_ERROR");
    expect(row?.note).toBe("ошибка кассира");
    expect(row?.reason).toBe("ADJUSTMENT");
    const detail = await owner.customerAdmin.detail({ customerId });
    expect(detail.transactions[0]?.adjustmentReason).toBe("CASHIER_ERROR");

    await expect(
      owner.customerAdmin.adjust({ memberId, delta: -5000, reason: "PROMO" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      owner.customerAdmin.adjust({ memberId, delta: 10, reason: "OTHER" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("Консультант: list/detail доступны, setFrozen/adjust — FORBIDDEN", async () => {
    const consultant = clientFor("member");
    const list = await consultant.customerAdmin.list({ page: 1, limit: 5 });
    expect(Array.isArray(list.items)).toBe(true);
    const detail = await consultant.customerAdmin.detail({ customerId });
    expect(detail.customer.customerId).toBe(customerId);
    await expect(
      consultant.customerAdmin.setFrozen({ memberId, frozen: true }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      consultant.customerAdmin.adjust({ memberId, delta: 1, reason: "PROMO" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
