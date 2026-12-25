import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouterClient } from "@orpc/server";
import { schema } from "@offerkit/db";

// Моки FIFO-движка и уровней клиента из @offerkit/core/loyalty: координатор ещё не
// объединил эти экспорты в packages/core/src/loyalty/index.ts, поэтому мы явно
// подставляем их поверх настоящего модуля (importOriginal + override), чтобы тест
// не зависел от реальной БД и от порядка слияния работы параллельных субагентов.
const tierFixtures = [
  {
    id: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    programId: "33333333-3333-4333-8333-333333333333",
    name: "Гость",
    threshold: 0,
    earnMultiplier: 2000, // 20% для упрощения теста (а) — главное, что отличается от DEFAULT_POS_CASHBACK_RATE
    sortOrder: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    programId: "33333333-3333-4333-8333-333333333333",
    name: "Постоянный клиент",
    threshold: 10000,
    earnMultiplier: 3000,
    sortOrder: 2,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "33333333-cccc-4ccc-8ccc-cccccccccccc",
    programId: "33333333-3333-4333-8333-333333333333",
    name: "Друг Доктора",
    threshold: 40000,
    earnMultiplier: 5000, // 50% ставка верхнего уровня — выше дефолтных 3%
    sortOrder: 3,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

vi.mock("@offerkit/core/loyalty", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrCreateDefaultTiers: vi.fn(async () => tierFixtures),
    getTierEarnRateBps: (tier: { earnMultiplier: number }) => tier.earnMultiplier,
    evaluateMemberTierUpgrade: vi.fn(async () => ({ changed: false, tier: tierFixtures[0] })),
    allocateRedemptionFifo: vi.fn(async () => ({ allocatedCents: 0 })),
    reverseAllocationsForTransaction: vi.fn(async () => ({ restoredCents: 0 })),
  };
});

const state = {
  minEarnOrderAmountCents: 1000,
  maxRedemptionPercentBps: 1500, // 15% — новый лимит списания этапа 23
  bonusTtlDays: 180,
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
            },
          ]);
        }
        if (table === schema.posProduct) {
          if (fields && "count" in fields) {
            return createChain(() => []);
          }
          return createChain(() => []);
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
          return Promise.resolve();
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === schema.loyaltyTransaction) {
          state.transactions.push(values);
          return {
            returning: async () => [{ id: `tx-${state.transactions.length}` }],
          };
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

describe("POS: уровни клиентов, лимит списания 15% и нулевой кешбэк при оплате бонусами (этап 23)", () => {
  beforeEach(() => {
    state.minEarnOrderAmountCents = 1000;
    state.maxRedemptionPercentBps = 1500;
    state.bonusTtlDays = 180;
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

  it("(а) при более высоком уровне клиента кешбэк считается по его ставке, а не по дефолтной 3%", async () => {
    const friendTier = tierFixtures[2];
    if (!friendTier) throw new Error("Missing friend tier fixture");
    state.member.currentTierId = friendTier.id; // Друг Доктора, 50%

    const owner = clientFor("admin");
    const res = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 10000,
      requestedDiscountCents: 0,
      items: [],
    });

    expect(res.order.cashbackRate).toBe(0.5);
    expect(res.order.projectedCashbackCents).toBe(5000); // 10000 * 0.5
  });

  it("(б) лимит списания — 15%, а не 50%: запрос на 20% от суммы отклоняется", async () => {
    const owner = clientFor("admin");

    await expect(
      owner.pos.commit({
        receiptId: "RCPT-TIER-LIMIT-1",
        phone: "+77012345678",
        totalAmountCents: 10000,
        discountCents: 2000, // 20% — превышает лимит 15% (1500)
        items: [],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("(б-доп) списание в пределах 15% проходит успешно", async () => {
    const owner = clientFor("admin");

    const res = await owner.pos.commit({
      receiptId: "RCPT-TIER-LIMIT-2",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 1500, // ровно 15% — допустимо
      items: [],
    });

    expect(res.loyalty.pointsDebited).toBe(1500);
  });

  it("(в) если appliedDiscountCents > 0, pointsEarned в calculate и commit равен 0", async () => {
    const owner = clientFor("admin");

    const calc = await owner.pos.calculate({
      phone: "+77012345678",
      totalAmountCents: 10000,
      requestedDiscountCents: 1000,
      items: [],
    });
    expect(calc.order.appliedDiscountCents).toBeGreaterThan(0);
    expect(calc.order.projectedCashbackCents).toBe(0);

    const committed = await owner.pos.commit({
      receiptId: "RCPT-ZERO-CASHBACK-1",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 1000,
      items: [],
    });

    expect(committed.loyalty.pointsDebited).toBe(1000);
    expect(committed.loyalty.pointsEarned).toBe(0);
  });

  it("без списания бонусов (discountCents = 0) кешбэк начисляется как обычно", async () => {
    const owner = clientFor("admin");

    const committed = await owner.pos.commit({
      receiptId: "RCPT-NORMAL-EARN-1",
      phone: "+77012345678",
      totalAmountCents: 10000,
      discountCents: 0,
      items: [],
    });

    expect(committed.loyalty.pointsDebited).toBe(0);
    expect(committed.loyalty.pointsEarned).toBeGreaterThan(0);
  });
});
