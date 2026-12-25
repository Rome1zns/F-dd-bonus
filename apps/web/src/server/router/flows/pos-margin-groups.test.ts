import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouterClient } from "@orpc/server";
import { schema } from "@offerkit/db";

interface MockProduct {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  marginGroup: string;
  deletedAt: Date | null;
  updatedAt: Date;
}

interface MockMarginGroupRow {
  code: string;
  label: string;
  description: string | null;
  multiplierBps: number;
  isExclusion: boolean;
  sortOrder: number;
  updatedAt: Date;
}

const state = {
  products: [] as MockProduct[],
  marginGroups: [] as MockMarginGroupRow[],
  minEarnOrderAmountCents: 1000,
  hasWorkspaceSetting: true,
  member: {
    id: "11111111-1111-4111-8111-111111111111",
    customerId: "22222222-2222-4222-8222-222222222222",
    programId: "33333333-3333-4333-8333-333333333333",
    balance: 5000,
    lifetimePoints: 5000,
    isFrozen: false,
  },
  customer: {
    id: "22222222-2222-4222-8222-222222222222",
    phone: "+77012345678",
    name: "Айгуль Тест",
  },
  program: {
    id: "33333333-3333-4333-8333-333333333333",
    campaignId: "44444444-4444-4444-8444-444444444444",
    pointsExpiryDays: null,
    metadata: { isDefault: true },
  },
  orders: new Map<string, Record<string, unknown>>(),
  transactions: [] as Array<Record<string, unknown>>,
  lastAssignedSkus: [] as string[],
  tiers: [] as Array<Record<string, unknown>>,
};

function createChain<T>(resolve: () => T) {
  const promise = Promise.resolve().then(resolve);
  const chain = {
    where: () => chain,
    groupBy: () => chain,
    limit: () => chain,
    for: () => chain,
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

function makeFakeDb() {
  const tx = {
    query: {
      loyaltyProgram: {
        findFirst: async () => state.program,
      },
      customer: {
        findFirst: async () => state.customer,
      },
      loyaltyMember: {
        findFirst: async () => state.member,
      },
      order: {
        findFirst: async () => {
          return state.orders.get("last") ?? null;
        },
      },
    },
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        if (table === schema.marginGroup) {
          return createChain(() => state.marginGroups);
        }
        if (table === schema.workspaceSetting) {
          return createChain(() =>
            state.hasWorkspaceSetting
              ? [{ minEarnOrderAmountCents: state.minEarnOrderAmountCents }]
              : [],
          );
        }
        if (table === schema.posProduct) {
          if (fields && "count" in fields) {
            return createChain(() => {
              const counts = new Map<string, number>();
              for (const p of state.products) {
                if (p.deletedAt !== null) continue;
                counts.set(p.marginGroup, (counts.get(p.marginGroup) ?? 0) + 1);
              }
              return Array.from(counts.entries()).map(([marginGroup, count]) => ({
                marginGroup,
                count,
              }));
            });
          }
          return createChain(() =>
            state.products
              .filter((p) => p.deletedAt === null)
              .map((p) => ({
                sku: p.sku,
                marginGroup: p.marginGroup,
                category: p.category,
              })),
          );
        }
        if (table === schema.loyaltyMember) {
          return createChain(() => [state.member]);
        }
        if (table === schema.loyaltyTier) {
          return createChain(() => state.tiers);
        }
        return createChain(() => []);
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === schema.loyaltyMember) {
            if (typeof values.balance === "number") {
              state.member.balance = values.balance;
            }
            if (typeof values.lifetimePoints === "number") {
              state.member.lifetimePoints = values.lifetimePoints;
            }
            return Promise.resolve();
          }
          if (table === schema.posProduct) {
            return {
              returning: async () => {
                const updated: Array<{ sku: string }> = [];
                for (const p of state.products) {
                  if (p.deletedAt !== null) continue;
                  if (
                    state.lastAssignedSkus.length === 0 ||
                    state.lastAssignedSkus.includes(p.sku)
                  ) {
                    p.marginGroup = String(values.marginGroup);
                    p.updatedAt = (values.updatedAt as Date) ?? new Date();
                    updated.push({ sku: p.sku });
                  }
                }
                return updated;
              },
            };
          }
          return Promise.resolve();
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === schema.loyaltyTransaction) {
          state.transactions.push(values);
          return Promise.resolve();
        }
        if (table === schema.loyaltyTier) {
          for (const def of values as unknown as Record<string, unknown>[]) {
            state.tiers.push({
              id: `tier-${state.tiers.length + 1}`,
              createdAt: new Date(),
              updatedAt: new Date(),
              ...def,
            });
          }
          return Promise.resolve();
        }
        if (table === schema.order) {
          const orderRecord = {
            id: "55555555-5555-4555-8555-555555555555",
            externalId: values.externalId,
            customerId: values.customerId,
            amount: values.amount,
            discountAmount: values.discountAmount,
            currency: values.currency,
            status: values.status,
            items: values.items,
            metadata: values.metadata,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          state.orders.set("last", orderRecord);
          return {
            returning: async () => [orderRecord],
          };
        }
        return {
          onConflictDoNothing: () => ({ returning: async () => [] }),
          returning: async () => [],
        };
      },
    }),
  };

  return {
    ...tx,
    transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  };
}

vi.mock("@/lib/db", () => ({
  db: () => makeFakeDb(),
}));

import { router } from "../index";

function clientFor(role: "admin" | "member") {
  const request = new Request("http://localhost:3000/api/v1/pos/margin-groups");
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

describe("POS margin groups router", () => {
  beforeEach(() => {
    const now = new Date();
    state.hasWorkspaceSetting = true;
    state.minEarnOrderAmountCents = 1000;
    state.marginGroups = [
      {
        code: "A",
        label: "А — Высокомаржинальные",
        description: "×1.0",
        multiplierBps: 10000,
        isExclusion: false,
        sortOrder: 1,
        updatedAt: now,
      },
      {
        code: "B",
        label: "Б — Стандартные",
        description: "×0.7",
        multiplierBps: 7000,
        isExclusion: false,
        sortOrder: 2,
        updatedAt: now,
      },
      {
        code: "C",
        label: "В — Низкомаржинальные",
        description: "×0.4",
        multiplierBps: 4000,
        isExclusion: false,
        sortOrder: 3,
        updatedAt: now,
      },
      {
        code: "D",
        label: "Г — Исключения",
        description: "×0.0",
        multiplierBps: 0,
        isExclusion: true,
        sortOrder: 4,
        updatedAt: now,
      },
    ];
    state.products = [
      {
        id: "p1",
        sku: "SKU-A",
        name: "Тонометр Omron",
        category: "Медтехника",
        marginGroup: "A",
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "p2",
        sku: "SKU-B",
        name: "Термометр цифровой",
        category: "Приборы",
        marginGroup: "B",
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "p3",
        sku: "SKU-C",
        name: "Бинт марлевый",
        category: "Расходники",
        marginGroup: "C",
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "p4",
        sku: "SKU-D",
        name: "Шприц уценка",
        category: "Уценка",
        marginGroup: "D",
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "p5",
        sku: "SKU-DEL",
        name: "Удалённый товар",
        category: "Медтехника",
        marginGroup: "A",
        deletedAt: now,
        updatedAt: now,
      },
    ];
    state.member = {
      id: "11111111-1111-4111-8111-111111111111",
      customerId: "22222222-2222-4222-8222-222222222222",
      programId: "33333333-3333-4333-8333-333333333333",
      balance: 5000,
      lifetimePoints: 5000,
      isFrozen: false,
    };
    state.orders.clear();
    state.transactions = [];
    state.lastAssignedSkus = [];
  });

  it("listMarginGroups возвращает 4 группы, подсчёт товаров и порог 1 000 ₸", async () => {
    const consultant = clientFor("member");
    const res = await consultant.pos.listMarginGroups();

    expect(res.minEarnOrderAmountCents).toBe(1000);
    expect(res.groups).toHaveLength(4);
    expect(res.groups.map((g) => g.code)).toEqual(["A", "B", "C", "D"]);

    const byCode = Object.fromEntries(res.groups.map((g) => [g.code, g]));
    expect(byCode.A?.multiplier).toBe(1);
    expect(byCode.A?.productCount).toBe(1); // удалённый SKU-DEL не учитывается
    expect(byCode.B?.multiplier).toBe(0.7);
    expect(byCode.B?.productCount).toBe(1);
    expect(byCode.C?.multiplier).toBe(0.4);
    expect(byCode.C?.productCount).toBe(1);
    expect(byCode.D?.multiplier).toBe(0);
    expect(byCode.D?.isExclusion).toBe(true);
    expect(byCode.D?.productCount).toBe(1);
  });

  it("listMarginGroups использует значения по умолчанию, если таблицы пусты", async () => {
    state.marginGroups = [];
    state.hasWorkspaceSetting = false;
    state.products = [];

    const owner = clientFor("admin");
    const res = await owner.pos.listMarginGroups();

    expect(res.minEarnOrderAmountCents).toBe(1000);
    expect(res.groups).toHaveLength(4);
    expect(res.groups.map((g) => g.multiplierBps)).toEqual([10000, 7000, 4000, 0]);
    expect(res.groups.every((g) => g.productCount === 0)).toBe(true);
  });

  it("assignMarginGroup: успех для Владельца, FORBIDDEN для Консультанта", async () => {
    const consultant = clientFor("member");
    await expect(
      consultant.pos.assignMarginGroup({ skus: ["SKU-A"], marginGroup: "B" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.lastAssignedSkus = ["SKU-A", "SKU-B"];
    const owner = clientFor("admin");
    const res = await owner.pos.assignMarginGroup({
      skus: ["SKU-A", "SKU-B"],
      marginGroup: "C",
    });

    expect(res.marginGroup).toBe("C");
    expect(res.updatedCount).toBe(2);
    expect(res.skus).toEqual(["SKU-A", "SKU-B"]);
    expect(res.updatedAt).toBeInstanceOf(Date);
    expect(state.products.find((p) => p.sku === "SKU-A")?.marginGroup).toBe("C");
    expect(state.products.find((p) => p.sku === "SKU-B")?.marginGroup).toBe("C");
  });

  it("calculate: потоварный расчёт по группам А/Б/В/Г", async () => {
    const owner = clientFor("admin");
    const res = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 40000,
      requestedDiscountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
        { sku: "SKU-B", name: "Термометр цифровой", quantity: 1, priceCents: 10000 },
        { sku: "SKU-C", name: "Бинт марлевый", quantity: 1, priceCents: 10000 },
        { sku: "SKU-D", name: "Шприц уценка", quantity: 1, priceCents: 10000 },
      ],
    });

    // Ставка уровня «Гость» (по умолчанию, этап 23) = 2%
    // 10000 * 0.02 * 1.0 = 200
    // 10000 * 0.02 * 0.7 = 140
    // 10000 * 0.02 * 0.4 = 80
    // 10000 * 0.02 * 0.0 = 0
    // Итого = 420
    expect(res.order.minEarnOrderAmountCents).toBe(1000);
    expect(res.order.belowMinEarnThreshold).toBe(false);
    expect(res.order.projectedCashbackCents).toBe(420);
    expect(res.order.itemBreakdown).toHaveLength(4);
    expect(res.order.itemBreakdown?.map((i) => i.marginGroup)).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    expect(res.order.itemBreakdown?.map((i) => i.pointsEarned)).toEqual([
      200,
      140,
      80,
      0,
    ]);
    expect(res.order.itemBreakdown?.[3]?.isExcluded).toBe(true);
  });

  it("calculate и commit: чек ниже порога 1 000 ₸ не начисляет бонусы", async () => {
    const owner = clientFor("admin");

    const calc = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 800,
      requestedDiscountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 800 },
      ],
    });

    expect(calc.order.minEarnOrderAmountCents).toBe(1000);
    expect(calc.order.belowMinEarnThreshold).toBe(true);
    expect(calc.order.projectedCashbackCents).toBe(0);
    expect(calc.order.itemBreakdown?.[0]?.pointsEarned).toBe(0);

    const committed = await owner.pos.commit({
      receiptId: "RCPT-BELOW-MIN-1",
      phone: "+77012345678",
      totalAmountCents: 800,
      discountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 800 },
      ],
    });

    expect(committed.loyalty.pointsEarned).toBe(0);
    expect(committed.order.minEarnOrderAmountCents).toBe(1000);
    expect(committed.order.belowMinEarnThreshold).toBe(true);
    expect(committed.order.itemBreakdown).toHaveLength(1);
    expect(state.transactions).toHaveLength(0);
  });

  it("commit сохраняет itemBreakdown в metadata и возвращает его при идемпотентном повторе", async () => {
    const owner = clientFor("admin");

    const first = await owner.pos.commit({
      receiptId: "RCPT-MARGIN-1",
      phone: "+77012345678",
      totalAmountCents: 20000,
      discountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
        { sku: "SKU-B", name: "Термометр цифровой", quantity: 1, priceCents: 10000 },
      ],
    });

    // Ставка уровня «Гость» (этап 23) = 2%: 200 + 140 = 340
    expect(first.loyalty.pointsEarned).toBe(340);
    expect(first.order.minEarnOrderAmountCents).toBe(1000);
    expect(first.order.belowMinEarnThreshold).toBe(false);
    expect(first.order.itemBreakdown?.map((i) => i.pointsEarned)).toEqual([200, 140]);

    const second = await owner.pos.commit({
      receiptId: "RCPT-MARGIN-1",
      phone: "+77012345678",
      totalAmountCents: 20000,
      discountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
        { sku: "SKU-B", name: "Термометр цифровой", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(second.loyalty.pointsEarned).toBe(340);
    expect(second.order.minEarnOrderAmountCents).toBe(1000);
    expect(second.order.belowMinEarnThreshold).toBe(false);
    expect(second.order.itemBreakdown).toEqual(first.order.itemBreakdown);
    expect(state.transactions).toHaveLength(1);
  });
});
