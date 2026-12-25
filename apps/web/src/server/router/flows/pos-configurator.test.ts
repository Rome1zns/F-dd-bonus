import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouterClient } from "@orpc/server";
import { schema } from "@offerkit/db";

interface MockWorkspaceSetting {
  id: string;
  minEarnOrderAmountCents: number;
  maxRedemptionPercentBps: number;
  bonusTtlDays: number;
  minMarginPercentBps: number;
  budgetWarningThresholdBps: number;
  budgetCriticalThresholdBps: number;
  dailyReportEnabled: boolean;
  ownerPhone: string | null;
  updatedAt: Date;
}

interface MockMarginGroupRow {
  code: schema.MarginGroupCode;
  label: string;
  description: string | null;
  multiplierBps: number;
  isExclusion: boolean;
  sortOrder: number;
  updatedAt: Date;
}

interface MockTierRow {
  id: string;
  programId: string;
  name: string;
  threshold: number;
  earnMultiplier: number;
  sortOrder: number;
}

const state = {
  program: {
    id: "33333333-3333-4333-8333-333333333333",
    campaignId: "44444444-4444-4444-8444-444444444444",
    pointsExpiryDays: null,
    metadata: { isDefault: true },
  },
  workspaceSetting: null as MockWorkspaceSetting | null,
  marginGroups: [] as MockMarginGroupRow[],
  tiers: [] as MockTierRow[],
  auditLogs: [] as Array<Record<string, unknown>>,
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
    },
    select: () => ({
      from: (table: unknown) => {
        if (table === schema.marginGroup) {
          return createChain(() => state.marginGroups);
        }
        if (table === schema.workspaceSetting) {
          return createChain(() => (state.workspaceSetting ? [state.workspaceSetting] : []));
        }
        if (table === schema.posProduct) {
          return createChain(() => []);
        }
        if (table === schema.loyaltyTier) {
          return createChain(() => state.tiers);
        }
        return createChain(() => []);
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
        if (table === schema.auditLog) {
          const rows = Array.isArray(values) ? values : [values];
          state.auditLogs.push(...rows);
          return Promise.resolve(rows);
        }
        if (table === schema.workspaceSetting) {
          const v = values as Partial<MockWorkspaceSetting>;
          const apply = (next: Partial<MockWorkspaceSetting>) => {
            state.workspaceSetting = {
              id: schema.WORKSPACE_SETTING_ID,
              minEarnOrderAmountCents:
                next.minEarnOrderAmountCents ??
                state.workspaceSetting?.minEarnOrderAmountCents ??
                1000,
              maxRedemptionPercentBps:
                next.maxRedemptionPercentBps ??
                state.workspaceSetting?.maxRedemptionPercentBps ??
                1500,
              bonusTtlDays: next.bonusTtlDays ?? state.workspaceSetting?.bonusTtlDays ?? 180,
              minMarginPercentBps:
                next.minMarginPercentBps ??
                state.workspaceSetting?.minMarginPercentBps ??
                1000,
              budgetWarningThresholdBps:
                next.budgetWarningThresholdBps ??
                state.workspaceSetting?.budgetWarningThresholdBps ??
                250,
              budgetCriticalThresholdBps:
                next.budgetCriticalThresholdBps ??
                state.workspaceSetting?.budgetCriticalThresholdBps ??
                300,
              dailyReportEnabled:
                next.dailyReportEnabled ??
                state.workspaceSetting?.dailyReportEnabled ??
                true,
              ownerPhone:
                next.ownerPhone !== undefined
                  ? next.ownerPhone
                  : (state.workspaceSetting?.ownerPhone ?? null),
              updatedAt: next.updatedAt ?? new Date(),
            };
          };
          return {
            onConflictDoUpdate: ({ set }: { set: Partial<MockWorkspaceSetting> }) => {
              apply(set);
              return Promise.resolve();
            },
            then: (onFulfilled?: (v: unknown) => unknown) => {
              apply(v);
              return Promise.resolve(onFulfilled ? onFulfilled(undefined) : undefined);
            },
          };
        }
        if (table === schema.marginGroup) {
          const v = values as unknown as MockMarginGroupRow;
          const upsert = (patch: Partial<MockMarginGroupRow>) => {
            const idx = state.marginGroups.findIndex((g) => g.code === v.code);
            if (idx >= 0 && state.marginGroups[idx]) {
              state.marginGroups[idx] = {
                ...state.marginGroups[idx],
                ...patch,
              };
            } else {
              state.marginGroups.push({
                ...v,
                ...patch,
              });
            }
          };
          return {
            onConflictDoUpdate: ({ set }: { set: Partial<MockMarginGroupRow> }) => {
              upsert(set);
              return Promise.resolve();
            },
            then: (onFulfilled?: (val: unknown) => unknown) => {
              upsert({});
              return Promise.resolve(onFulfilled ? onFulfilled(undefined) : undefined);
            },
          };
        }
        if (table === schema.loyaltyTier) {
          const rows = Array.isArray(values) ? values : [values];
          for (const row of rows) {
            state.tiers.push({
              id: `tier-${state.tiers.length + 1}`,
              programId: String(row.programId),
              name: String(row.name),
              threshold: Number(row.threshold),
              earnMultiplier: Number(row.earnMultiplier),
              sortOrder: Number(row.sortOrder),
            });
          }
          return Promise.resolve(rows);
        }
        return Promise.resolve();
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === schema.loyaltyTier) {
            // Обновим первый подходящий уровень для проверки изменения параметров
            // (drizzle where-условие не разбираем в моке, сопоставляем через очередь обновлений ниже)
            const pending = tierUpdateQueue.shift();
            const target = pending
              ? state.tiers.find((t) => t.id === pending)
              : state.tiers[0];
            if (target) {
              if (typeof values.threshold === "number") target.threshold = values.threshold;
              if (typeof values.earnMultiplier === "number") {
                target.earnMultiplier = values.earnMultiplier;
              }
            }
          }
          return Promise.resolve();
        },
      }),
    }),
  };

  return {
    transaction: async <T>(fn: (trx: typeof tx) => Promise<T>) => fn(tx),
  };
}

const tierUpdateQueue: string[] = [];

vi.mock("@/lib/db", () => ({
  db: () => makeFakeDb(),
}));

import { router } from "@/server/router";

function makeClient(role: "admin" | "member") {
  const request = new Request("http://localhost:3000/api/v1/pos/bonus-rules", {
    headers: {
      "x-forwarded-for": "127.0.0.1",
      "user-agent": "vitest-agent",
    },
  });
  return createRouterClient(router, {
    context: {
      request,
      headers: request.headers,
      trustedUser: {
        id: role === "admin" ? "user-owner" : "user-member",
        email: role === "admin" ? "owner@dd.kz" : "member@dd.kz",
        role,
        actorKind: "user",
        scopes: ["*"],
        rateLimitRps: null,
      },
    },
  });
}

describe("pos.updateBonusRulesConfig (конфигуратор и аудит-лог)", () => {
  beforeEach(() => {
    tierUpdateQueue.length = 0;
    state.auditLogs = [];
    state.workspaceSetting = {
      id: schema.WORKSPACE_SETTING_ID,
      minEarnOrderAmountCents: 1000,
      maxRedemptionPercentBps: 1500,
      bonusTtlDays: 180,
      minMarginPercentBps: 1000,
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      dailyReportEnabled: true,
      ownerPhone: null,
      updatedAt: new Date(),
    };
    state.marginGroups = [
      {
        code: "A",
        label: "Группа А",
        description: null,
        multiplierBps: 10000,
        isExclusion: false,
        sortOrder: 1,
        updatedAt: new Date(),
      },
      {
        code: "B",
        label: "Группа Б",
        description: null,
        multiplierBps: 7000,
        isExclusion: false,
        sortOrder: 2,
        updatedAt: new Date(),
      },
    ];
    state.tiers = [
      {
        id: "tier-guest",
        programId: state.program.id,
        name: "Гость",
        threshold: 0,
        earnMultiplier: 200,
        sortOrder: 1,
      },
      {
        id: "tier-regular",
        programId: state.program.id,
        name: "Постоянный клиент",
        threshold: 10000,
        earnMultiplier: 300,
        sortOrder: 2,
      },
      {
        id: "tier-friend",
        programId: state.program.id,
        name: "Друг Доктора",
        threshold: 40000,
        earnMultiplier: 500,
        sortOrder: 3,
      },
    ];
  });

  it("Консультант (role: 'member') получает FORBIDDEN", async () => {
    const client = makeClient("member");
    await expect(
      client.pos.updateBonusRulesConfig({ bonusTtlDays: 90 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.auditLogs).toHaveLength(0);
  });

  it("budgetCriticalThresholdBps < budgetWarningThresholdBps → BAD_REQUEST", async () => {
    const client = makeClient("admin");
    await expect(
      client.pos.updateBonusRulesConfig({
        budgetWarningThresholdBps: 400,
        budgetCriticalThresholdBps: 300,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.auditLogs).toHaveLength(0);
  });

  it("Невалидный ownerPhone → BAD_REQUEST", async () => {
    const client = makeClient("admin");
    await expect(
      client.pos.updateBonusRulesConfig({ ownerPhone: "12345" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.auditLogs).toHaveLength(0);
  });

  it("Владелец (role: 'admin') успешно сохраняет настройки, группы, уровни и пишет auditLog", async () => {
    const client = makeClient("admin");
    tierUpdateQueue.push("tier-regular");

    const result = await client.pos.updateBonusRulesConfig({
      minEarnOrderAmountCents: 1500,
      bonusTtlDays: 120,
      maxRedemptionPercentBps: 2000,
      minMarginPercentBps: 1200,
      budgetWarningThresholdBps: 200,
      budgetCriticalThresholdBps: 350,
      dailyReportEnabled: false,
      ownerPhone: "8 701 234 56 78",
      groups: [{ code: "B", multiplierBps: 8000, isExclusion: false }],
      tiers: [{ id: "tier-regular", threshold: 15000, earnRateBps: 350 }],
    });

    expect(result.settings).toEqual({
      minEarnOrderAmountCents: 1500,
      bonusTtlDays: 120,
      maxRedemptionPercentBps: 2000,
      minMarginPercentBps: 1200,
      budgetWarningThresholdBps: 200,
      budgetCriticalThresholdBps: 350,
      dailyReportEnabled: false,
      ownerPhone: "+77012345678",
    });

    const groupB = result.groups.find((g) => g.code === "B");
    expect(groupB?.multiplierBps).toBe(8000);
    expect(groupB?.multiplier).toBe(0.8);

    const regularTier = result.tiers.find((t) => t.id === "tier-regular");
    expect(regularTier?.threshold).toBe(15000);
    expect(regularTier?.earnRateBps).toBe(350);
    expect(regularTier?.earnRatePercent).toBe(3.5);

    expect(state.auditLogs).toHaveLength(1);
    const logEntry = state.auditLogs[0];
    if (!logEntry) throw new Error("Expected audit log entry");
    expect(logEntry.actor).toBe("user");
    expect(logEntry.actorId).toBe("user-owner");
    expect(logEntry.action).toBe("updateBonusRulesConfig");
    expect(logEntry.entity).toBe("bonus_rules");
    expect(logEntry.entityId).toBe(schema.WORKSPACE_SETTING_ID);
    expect(logEntry.ip).toBe("127.0.0.1");
    expect(logEntry.userAgent).toBe("vitest-agent");
    expect((logEntry.before as typeof result).settings.bonusTtlDays).toBe(180);
    expect((logEntry.after as typeof result).settings.bonusTtlDays).toBe(120);
    expect((logEntry.after as typeof result).settings.ownerPhone).toBe("+77012345678");
  });
});
