import { beforeEach, describe, expect, it, vi } from "vitest";
import { createJobRegistry, enqueueJob } from "@offerkit/core/jobs";
import {
  BONUS_EXPIRY_WARNING_JOB,
  registerBonusExpiryWarningHandler,
  runExpiryWarningSweep,
} from "./bonus-expiry-warning.ts";

vi.mock("@offerkit/core/jobs", async () => {
  const actual = await vi.importActual<object>("@offerkit/core/jobs");
  return { ...actual, enqueueJob: vi.fn(() => Promise.resolve()) };
});

/**
 * Простая цепочка-заглушка под drizzle query builder: каждый метод
 * (.from/.where/.limit/...) возвращает ту же цепочку, а await резолвит
 * следующий элемент из очереди selectResults (по порядку вызовов db.select()).
 */
function createMockDb(selectResults: unknown[][]) {
  let selectIndex = 0;
  const updateCalls: Array<{ table: unknown; values: Record<string, unknown> }> = [];

  interface MockChain {
    from: () => MockChain;
    where: () => MockChain;
    limit: () => MockChain;
    orderBy: () => MockChain;
    groupBy: () => MockChain;
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise<unknown>;
  }

  function makeChain(resolver: () => Promise<unknown>): MockChain {
    const chain: MockChain = {
      from: () => chain,
      where: () => chain,
      limit: () => chain,
      orderBy: () => chain,
      groupBy: () => chain,
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        resolver().then(resolve, reject),
    };
    return chain;
  }

  const db = {
    select: vi.fn(() =>
      makeChain(() => Promise.resolve(selectResults[selectIndex++] ?? [])),
    ),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(() => {
          updateCalls.push({ table, values });
          return Promise.resolve();
        }),
      })),
    })),
  };

  return { db, updateCalls };
}

function createMockDispatcher() {
  return { notifyExpiryWarningAsync: vi.fn() } as unknown as {
    notifyExpiryWarningAsync: ReturnType<typeof vi.fn>;
  };
}

describe("runExpiryWarningSweep", () => {
  const now = new Date("2026-12-23T05:00:00.000Z");

  it("(а) партия с remaining>0 и известным клиентом — отправляет предупреждение и помечает expiryWarnedAt", async () => {
    const expiresAt = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000); // через 10 дней
    const candidate = { id: "tx-1", memberId: "member-1", delta: 500, expiresAt };

    const { db, updateCalls } = createMockDb([
      [candidate], // кандидаты
      [{ allocated: 100 }], // уже списано по FIFO -> remaining = 400
      [{ customerId: "customer-1" }], // loyaltyMember
      [{ name: "Асель", phone: "+77011234567" }], // customer
    ]);
    const dispatcher = createMockDispatcher();

    const result = await runExpiryWarningSweep(db as never, dispatcher as never, now);

    expect(result).toEqual({ checked: 1, warned: 1 });
    expect(dispatcher.notifyExpiryWarningAsync).toHaveBeenCalledTimes(1);
    expect(dispatcher.notifyExpiryWarningAsync).toHaveBeenCalledWith("+77011234567", {
      customerName: "Асель",
      amountKzt: 400,
      daysLeft: 10,
      expiresAtLabel: expect.stringMatching(/^\d{2}\.\d{2}\.\d{4}$/) as unknown,
    });

    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]?.values).toEqual({ expiryWarnedAt: now });
  });

  it("(б) партия с remaining=0 (полностью списана через FIFO) — не отправляет, но помечает expiryWarnedAt", async () => {
    const expiresAt = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    const candidate = { id: "tx-2", memberId: "member-2", delta: 300, expiresAt };

    const { db, updateCalls } = createMockDb([
      [candidate],
      [{ allocated: 300 }], // всё списано -> remaining = 0
    ]);
    const dispatcher = createMockDispatcher();

    const result = await runExpiryWarningSweep(db as never, dispatcher as never, now);

    expect(result).toEqual({ checked: 1, warned: 0 });
    expect(dispatcher.notifyExpiryWarningAsync).not.toHaveBeenCalled();
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]?.values).toEqual({ expiryWarnedAt: now });
  });

  it("(в) клиент не найден — не бросает исключение, помечает expiryWarnedAt", async () => {
    const expiresAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const candidate = { id: "tx-3", memberId: "member-3", delta: 200, expiresAt };

    const { db, updateCalls } = createMockDb([
      [candidate],
      [{ allocated: 0 }], // remaining = 200
      [], // loyaltyMember не найден
    ]);
    const dispatcher = createMockDispatcher();

    await expect(
      runExpiryWarningSweep(db as never, dispatcher as never, now),
    ).resolves.toEqual({ checked: 1, warned: 0 });
    expect(dispatcher.notifyExpiryWarningAsync).not.toHaveBeenCalled();
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]?.values).toEqual({ expiryWarnedAt: now });
  });

  it("(в-доп) клиент найден, но телефон пуст — не отправляет, но помечает expiryWarnedAt", async () => {
    const expiresAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const candidate = { id: "tx-4", memberId: "member-4", delta: 200, expiresAt };

    const { db, updateCalls } = createMockDb([
      [candidate],
      [{ allocated: 0 }],
      [{ customerId: "customer-4" }],
      [{ name: "Данияр", phone: null }],
    ]);
    const dispatcher = createMockDispatcher();

    const result = await runExpiryWarningSweep(db as never, dispatcher as never, now);

    expect(result).toEqual({ checked: 1, warned: 0 });
    expect(dispatcher.notifyExpiryWarningAsync).not.toHaveBeenCalled();
    expect(updateCalls).toHaveLength(1);
  });

  it("не падает, если обработка одной партии выбросила исключение — остальные обрабатываются", async () => {
    const expiresAtOk = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const candidateBad = { id: "tx-bad", memberId: "member-bad", delta: 100, expiresAt: expiresAtOk };
    const candidateOk = { id: "tx-ok", memberId: "member-ok", delta: 150, expiresAt: expiresAtOk };

    let selectCall = 0;
    const db = {
      select: vi.fn(() => {
        const callIndex = selectCall++;
        interface ErrChain {
          from: () => ErrChain;
          where: () => ErrChain;
          limit: () => ErrChain;
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise<unknown>;
        }
        const chain: ErrChain = {
          from: () => chain,
          where: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
            if (callIndex === 0) return Promise.resolve([candidateBad, candidateOk]).then(resolve, reject);
            if (callIndex === 1) return Promise.reject(new Error("db boom")).then(resolve, reject);
            if (callIndex === 2) return Promise.resolve([{ allocated: 0 }]).then(resolve, reject);
            if (callIndex === 3) return Promise.resolve([]).then(resolve, reject);
            return Promise.resolve([]).then(resolve, reject);
          },
        };
        return chain;
      }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => Promise.resolve()),
        })),
      })),
    };
    const dispatcher = createMockDispatcher();

    const result = await runExpiryWarningSweep(db as never, dispatcher as never, now);

    expect(result.checked).toBe(2);
    expect(result.warned).toBe(0);
  });
});

describe("registerBonusExpiryWarningHandler", () => {
  beforeEach(() => vi.clearAllMocks());

  it("перепланирует следующий запуск после успешного прогона", async () => {
    const { db } = createMockDb([[], []]);
    const registry = createJobRegistry();
    registerBonusExpiryWarningHandler(registry, db as never);

    await registry.get(BONUS_EXPIRY_WARNING_JOB)?.({ jobId: "j", attempt: 1, payload: {} });

    expect(enqueueJob).toHaveBeenCalledWith(
      db,
      BONUS_EXPIRY_WARNING_JOB,
      {},
      { runAt: expect.any(Date) as unknown },
    );
  });

  it("перепланирует и не бросает, даже если прогон упал с ошибкой", async () => {
    const db = {
      select: vi.fn(() => {
        throw new Error("boom");
      }),
    };
    const registry = createJobRegistry();
    registerBonusExpiryWarningHandler(registry, db as never);

    await expect(
      registry.get(BONUS_EXPIRY_WARNING_JOB)?.({ jobId: "j", attempt: 1, payload: {} }),
    ).resolves.toBeUndefined();
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });
});
