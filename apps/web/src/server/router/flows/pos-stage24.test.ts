import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouterClient } from "@orpc/server";
import { schema } from "@offerkit/db";

interface MockProduct {
  id: string;
  sku: string;
  name: string;
  brand: string | null;
  priceCents: number;
  stockQuantity: number;
  category: string | null;
  marginGroup: string;
  costCents: number | null;
  metadata?: Record<string, unknown>;
  deletedAt: Date | null;
  updatedAt: Date;
}

const tierFixtures = [
  {
    id: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    programId: "33333333-3333-4333-8333-333333333333",
    name: "Гость",
    threshold: 0,
    earnMultiplier: 200, // 2%
    sortOrder: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const { reverseAllocationsMock } = vi.hoisted(() => ({
  reverseAllocationsMock: vi.fn(async () => ({ restoredCents: 0 })),
}));

vi.mock("@offerkit/core/loyalty", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrCreateDefaultTiers: vi.fn(async () => tierFixtures),
    getTierEarnRateBps: (tier: { earnMultiplier: number }) => tier.earnMultiplier,
    evaluateMemberTierUpgrade: vi.fn(async () => ({ changed: false, tier: tierFixtures[0] })),
    allocateRedemptionFifo: vi.fn(async () => ({ allocatedCents: 0 })),
    reverseAllocationsForTransaction: reverseAllocationsMock,
  };
});

const state = {
  minEarnOrderAmountCents: 1000,
  maxRedemptionPercentBps: 1500, // 15%
  bonusTtlDays: 180,
  minMarginPercentBps: 1000, // 10%
  products: [] as MockProduct[],
  member: {
    id: "11111111-1111-4111-8111-111111111111",
    customerId: "22222222-2222-4222-8222-222222222222",
    programId: "33333333-3333-4333-8333-333333333333",
    balance: 50000,
    lifetimePoints: 50000,
    isFrozen: false,
    currentTierId: null as string | null,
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
};

function createChain<T>(resolve: () => T) {
  const promise = Promise.resolve().then(resolve);
  const chain = {
    where: () => chain,
    groupBy: () => chain,
    orderBy: () => chain,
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
        findFirst: async () => state.orders.get("last") ?? null,
      },
    },
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        if (table === schema.marginGroup) {
          return createChain(() => []);
        }
        if (table === schema.workspaceSetting) {
          return createChain(() => [
            {
              minEarnOrderAmountCents: state.minEarnOrderAmountCents,
              maxRedemptionPercentBps: state.maxRedemptionPercentBps,
              bonusTtlDays: state.bonusTtlDays,
              minMarginPercentBps: state.minMarginPercentBps,
            },
          ]);
        }
        if (table === schema.posProduct) {
          if (fields && "count" in fields) {
            return createChain(() => []);
          }
          return createChain(() =>
            state.products
              .filter((p) => p.deletedAt === null)
              .map((p) => ({
                id: p.id,
                sku: p.sku,
                marginGroup: p.marginGroup,
                category: p.category,
                costCents: p.costCents,
              })),
          );
        }
        if (table === schema.loyaltyTier) {
          return createChain(() => tierFixtures);
        }
        if (table === schema.loyaltyMember) {
          return createChain(() => [state.member]);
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
            if (typeof values.currentTierId !== "undefined") {
              state.member.currentTierId = values.currentTierId as string | null;
            }
            return Promise.resolve();
          }
          if (table === schema.order) {
            const current = state.orders.get("last");
            if (current) {
              state.orders.set("last", {
                ...current,
                ...values,
              });
            }
            return Promise.resolve();
          }
          return Promise.resolve();
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
        if (table === schema.loyaltyTransaction) {
          const txRow = values as Record<string, unknown>;
          state.transactions.push(txRow);
          return {
            returning: async () => [{ id: `tx-${state.transactions.length}` }],
          };
        }
        if (table === schema.posProduct) {
          const rows = Array.isArray(values) ? values : [values];
          const synced: MockProduct[] = rows.map((row, idx) => {
            const existing = state.products.find((p) => p.sku === row.sku);
            const record: MockProduct = {
              id: existing?.id ?? `66666666-6666-4666-8666-${String(idx + 1).padStart(12, "0")}`,
              sku: String(row.sku),
              name: String(row.name),
              brand: (row.brand as string | null) ?? null,
              priceCents: Number(row.priceCents ?? 0),
              stockQuantity: Number(row.stockQuantity ?? 0),
              category: (row.category as string | null) ?? null,
              marginGroup: String(row.marginGroup ?? existing?.marginGroup ?? "A"),
              costCents:
                row.costCents === undefined
                  ? existing?.costCents ?? null
                  : (row.costCents as number | null),
              metadata: (row.metadata as Record<string, unknown>) ?? {},
              deletedAt: null,
              updatedAt: (row.updatedAt as Date) ?? new Date(),
            };
            if (existing) {
              Object.assign(existing, record);
            } else {
              state.products.push(record);
            }
            return record;
          });
          return {
            onConflictDoUpdate: () => ({
              returning: async () => synced,
            }),
            returning: async () => synced,
          };
        }
        if (table === schema.order) {
          const v = values as Record<string, unknown>;
          const orderRecord = {
            id: "55555555-5555-4555-8555-555555555555",
            externalId: v.externalId,
            customerId: v.customerId,
            amount: v.amount,
            discountAmount: v.discountAmount,
            currency: v.currency,
            status: v.status,
            items: v.items,
            metadata: v.metadata,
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
  const request = new Request("http://localhost:3000/api/v1/pos/calculate");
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

describe("POS: защита маржи 10%, невозврат бонусов и частичный возврат (этап 24)", () => {
  beforeEach(() => {
    const now = new Date();
    reverseAllocationsMock.mockClear();
    state.minEarnOrderAmountCents = 1000;
    state.maxRedemptionPercentBps = 1500; // 15%
    state.bonusTtlDays = 180;
    state.minMarginPercentBps = 1000; // 10%
    state.products = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        sku: "SKU-LOW-MARGIN",
        name: "Тонометр с низкой маржой",
        brand: "Omron",
        priceCents: 10000,
        stockQuantity: 10,
        category: "Медтехника",
        marginGroup: "A",
        // При цене 10 000 и себестоимости 8 100 минимальная выручка для маржи 10%:
        // revenueMin = 8100 / 0.9 = 9000 => maxDiscount = 1000 (строже лимита 15% = 1500)
        costCents: 8100,
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        sku: "SKU-NO-COST",
        name: "Термометр без себестоимости",
        brand: null,
        priceCents: 10000,
        stockQuantity: 5,
        category: "Приборы",
        marginGroup: "A",
        costCents: null,
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "10000000-0000-4000-8000-000000000003",
        sku: "SKU-A",
        name: "Тонометр Omron",
        brand: "Omron",
        priceCents: 10000,
        stockQuantity: 8,
        category: "Медтехника",
        marginGroup: "A",
        costCents: 5000,
        deletedAt: null,
        updatedAt: now,
      },
      {
        id: "10000000-0000-4000-8000-000000000004",
        sku: "SKU-D",
        name: "Шприц уценка",
        brand: null,
        priceCents: 10000,
        stockQuantity: 20,
        category: "Уценка",
        marginGroup: "D",
        costCents: 5000,
        deletedAt: null,
        updatedAt: now,
      },
    ];
    state.member = {
      id: "11111111-1111-4111-8111-111111111111",
      customerId: "22222222-2222-4222-8222-222222222222",
      programId: "33333333-3333-4333-8333-333333333333",
      balance: 50000,
      lifetimePoints: 50000,
      isFrozen: false,
      currentTierId: null,
    };
    state.orders.clear();
    state.transactions = [];
  });

  it("calculate и commit: защита минимальной маржи 10% ограничивает скидку и блокирует commit при превышении", async () => {
    const owner = clientFor("admin");

    const calc = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 10000,
      requestedDiscountCents: 1500, // 15% разрешено правилом списания, но роняет маржу ниже 10%
      items: [
        { sku: "SKU-LOW-MARGIN", name: "Тонометр с низкой маржой", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(calc.order.marginProtectionMaxDiscountCents).toBe(1000);
    expect(calc.order.maxDiscountCents).toBe(1000);
    expect(calc.order.appliedDiscountCents).toBe(1000);

    await expect(
      owner.pos.commit({
        receiptId: "RCPT-MARGIN-BLOCK-1",
        phone: "+77012345678",
        totalAmountCents: 10000,
        discountCents: 1500,
        items: [
          { sku: "SKU-LOW-MARGIN", name: "Тонометр с низкой маржой", quantity: 1, priceCents: 10000 },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Скидка ровно до порога маржи 10% (1000) проходит успешно
    const ok = await owner.pos.commit({
      receiptId: "RCPT-MARGIN-OK-1",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 1000,
      items: [
        { sku: "SKU-LOW-MARGIN", name: "Тонометр с низкой маржой", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(ok.loyalty.pointsDebited).toBe(1000);
  });

  it("неизвестная себестоимость (costCents: null): ограничение по марже не применяется", async () => {
    const owner = clientFor("admin");

    const calc = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 10000,
      requestedDiscountCents: 1500,
      items: [
        { sku: "SKU-NO-COST", name: "Термометр без себестоимости", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(calc.order.marginProtectionMaxDiscountCents).toBeUndefined();
    expect(calc.order.maxDiscountCents).toBe(1500);
    expect(calc.order.appliedDiscountCents).toBe(1500);

    const committed = await owner.pos.commit({
      receiptId: "RCPT-NO-COST-OK-1",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 1500,
      items: [
        { sku: "SKU-NO-COST", name: "Термометр без себестоимости", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(committed.loyalty.pointsDebited).toBe(1500);
  });

  it("refund: для чека, оплаченного бонусами, списанные бонусы НЕ возвращаются (pointsRestored === 0)", async () => {
    const owner = clientFor("admin");

    const committed = await owner.pos.commit({
      receiptId: "RCPT-NO-RESTORE-1",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 1000,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
      ],
    });

    const balanceAfterSale = committed.loyalty.balanceAfter;
    expect(committed.loyalty.pointsDebited).toBe(1000);
    expect(committed.loyalty.pointsEarned).toBe(0);

    const refunded = await owner.pos.refund({
      receiptId: "RCPT-NO-RESTORE-1",
      refundReceiptId: "REF-NO-RESTORE-1",
      returnAmountCents: 10000,
    });

    expect(refunded.loyalty.pointsRestored).toBe(0);
    expect(refunded.loyalty.pointsRevoked).toBe(0);
    expect(refunded.loyalty.balanceAfter).toBe(balanceAfterSale);
    expect(reverseAllocationsMock).not.toHaveBeenCalled();
  });

  it("refund: частичный позиционный возврат — товар группы D не аннулирует кешбэк, а товар группы A аннулирует только свою долю", async () => {
    const owner = clientFor("admin");

    // Покупка: SKU-A (10 000, группа A, ставка 2% -> 200 бонусов) + SKU-D (10 000, группа D -> 0 бонусов)
    const committed = await owner.pos.commit({
      receiptId: "RCPT-PARTIAL-ITEMS-1",
      phone: "+77012345678",
      totalAmountCents: 20000,
      discountCents: 0,
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
        { sku: "SKU-D", name: "Шприц уценка", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(committed.loyalty.pointsEarned).toBe(200);
    const balanceAfterSale = committed.loyalty.balanceAfter;

    // 1. Возврат товара из группы D (исключение) — кешбэк за SKU-A НЕ аннулируется
    const refundGroupD = await owner.pos.refund({
      receiptId: "RCPT-PARTIAL-ITEMS-1",
      refundReceiptId: "REF-GROUP-D-1",
      items: [
        { sku: "SKU-D", name: "Шприц уценка", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(refundGroupD.loyalty.pointsRevoked).toBe(0);
    expect(refundGroupD.loyalty.balanceAfter).toBe(balanceAfterSale);

    // 2. Возврат товара из группы A — аннулируется только его доля (200 бонусов)
    const refundGroupA = await owner.pos.refund({
      receiptId: "RCPT-PARTIAL-ITEMS-1",
      refundReceiptId: "REF-GROUP-A-1",
      items: [
        { sku: "SKU-A", name: "Тонометр Omron", quantity: 1, priceCents: 10000 },
      ],
    });

    expect(refundGroupA.loyalty.pointsRevoked).toBe(200);
    expect(refundGroupA.loyalty.balanceAfter).toBe(balanceAfterSale - 200);
  });

  it("catalogSync: принимает и возвращает costCents", async () => {
    const owner = clientFor("admin");

    const synced = await owner.pos.catalogSync({
      syncSource: "1C_ENTERPRISE",
      items: [
        {
          sku: "SKU-NEW-COST",
          name: "Небулайзер компрессорный",
          brand: "Omron",
          priceCents: 25000,
          stockQuantity: 12,
          category: "Медтехника",
          costCents: 17500,
        },
        {
          sku: "SKU-NO-COST-SYNC",
          name: "Маска защитная",
          priceCents: 500,
          stockQuantity: 100,
        },
      ],
    });

    expect(synced.processedCount).toBe(2);
    expect(synced.createdCount).toBe(2);
    expect(synced.updatedCount).toBe(0);

    const bySku = Object.fromEntries(synced.items.map((item) => [item.sku, item]));
    expect(bySku["SKU-NEW-COST"]?.costCents).toBe(17500);
    expect(bySku["SKU-NO-COST-SYNC"]?.costCents).toBeNull();
  });
});
