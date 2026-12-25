import { describe, expect, it } from "vitest";
import type { Db } from "@offerkit/db";
import { adjustMemberBalance, parseCustomerSearch, setMemberFrozen } from "./customer-admin.ts";

interface FakeState {
  member: { id: string; balance: number; isFrozen: boolean } | null;
  inserted: Record<string, unknown>[];
  updates: Record<string, unknown>[];
}

/** Минимальный мок транзакции drizzle: select().from().where().limit().for() / insert / update. */
function fakeDb(state: FakeState): Db {
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => ({
            for: () => Promise.resolve(state.member ? [{ ...state.member }] : []),
          }),
        }),
      }),
    }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        state.inserted.push(v);
        return { returning: () => Promise.resolve([{ id: "tx-1" }]) };
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        state.updates.push(v);
        return { where: () => Promise.resolve() };
      },
    }),
  };
  const db = { transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) };
  return db as unknown as Db;
}

function state(balance = 100, isFrozen = false): FakeState {
  return { member: { id: "m1", balance, isFrozen }, inserted: [], updates: [] };
}

describe("adjustMemberBalance", () => {
  it("начисление: пишет транзакцию и новый баланс", async () => {
    const s = state(100);
    const r = await adjustMemberBalance(fakeDb(s), {
      memberId: "m1",
      delta: 50,
      reason: "COMPENSATION",
      comment: "  извинение  ",
    });
    expect(r).toEqual({ ok: true, transactionId: "tx-1", balance: 150 });
    expect(s.inserted[0]).toMatchObject({
      memberId: "m1",
      delta: 50,
      balanceAfter: 150,
      reason: "ADJUSTMENT",
      adjustmentReason: "COMPENSATION",
      note: "извинение",
    });
    expect(s.updates[0]).toMatchObject({ balance: 150 });
    expect(s.updates[0]).not.toHaveProperty("lifetimePoints");
  });

  it("списание: уменьшает баланс; комментарий не нужен", async () => {
    const s = state(100);
    const r = await adjustMemberBalance(fakeDb(s), {
      memberId: "m1",
      delta: -30,
      reason: "CASHIER_ERROR",
    });
    expect(r).toEqual({ ok: true, transactionId: "tx-1", balance: 70 });
    expect(s.inserted[0]).toMatchObject({ note: null, adjustmentReason: "CASHIER_ERROR" });
  });

  it("списание ровно в ноль допустимо, ниже нуля — нет", async () => {
    const ok = await adjustMemberBalance(fakeDb(state(100)), {
      memberId: "m1",
      delta: -100,
      reason: "PROMO",
    });
    expect(ok).toMatchObject({ ok: true, balance: 0 });

    const s = state(100);
    const bad = await adjustMemberBalance(fakeDb(s), {
      memberId: "m1",
      delta: -101,
      reason: "PROMO",
    });
    expect(bad).toMatchObject({ ok: false, code: "insufficient_balance" });
    expect(s.inserted).toHaveLength(0);
    expect(s.updates).toHaveLength(0);
  });

  it("OTHER без комментария (или из пробелов) отклоняется", async () => {
    const s = state();
    for (const comment of [undefined, "", "   "]) {
      const r = await adjustMemberBalance(fakeDb(s), {
        memberId: "m1",
        delta: 10,
        reason: "OTHER",
        ...(comment === undefined ? {} : { comment }),
      });
      expect(r).toMatchObject({ ok: false, code: "comment_required" });
    }
    expect(s.inserted).toHaveLength(0);
  });

  it("OTHER с комментарием проходит", async () => {
    const r = await adjustMemberBalance(fakeDb(state()), {
      memberId: "m1",
      delta: 10,
      reason: "OTHER",
      comment: "ручная правка",
    });
    expect(r).toMatchObject({ ok: true, balance: 110 });
  });

  it("delta = 0 или нецелое — validation_error", async () => {
    for (const delta of [0, 1.5]) {
      const r = await adjustMemberBalance(fakeDb(state()), {
        memberId: "m1",
        delta,
        reason: "PROMO",
      });
      expect(r).toMatchObject({ ok: false, code: "validation_error" });
    }
  });

  it("member_not_found", async () => {
    const s = state();
    s.member = null;
    const r = await adjustMemberBalance(fakeDb(s), {
      memberId: "nope",
      delta: 10,
      reason: "PROMO",
    });
    expect(r).toMatchObject({ ok: false, code: "member_not_found" });
  });

  it("работает для замороженного участника", async () => {
    const r = await adjustMemberBalance(fakeDb(state(10, true)), {
      memberId: "m1",
      delta: 5,
      reason: "PROMO",
    });
    expect(r).toMatchObject({ ok: true, balance: 15 });
  });
});

describe("setMemberFrozen", () => {
  it("замораживает и размораживает", async () => {
    const s = state(0, false);
    expect(await setMemberFrozen(fakeDb(s), { memberId: "m1", frozen: true })).toEqual({
      ok: true,
      memberId: "m1",
      isFrozen: true,
    });
    expect(s.updates[0]).toMatchObject({ isFrozen: true });
  });

  it("идемпотентно: повтор не делает UPDATE", async () => {
    const s = state(0, true);
    const r = await setMemberFrozen(fakeDb(s), { memberId: "m1", frozen: true });
    expect(r).toMatchObject({ ok: true, isFrozen: true });
    expect(s.updates).toHaveLength(0);
  });

  it("member_not_found", async () => {
    const s = state();
    s.member = null;
    expect(await setMemberFrozen(fakeDb(s), { memberId: "x", frozen: true })).toMatchObject({
      ok: false,
      code: "member_not_found",
    });
  });
});

describe("parseCustomerSearch", () => {
  it("оставляет только цифры, если они есть", () => {
    expect(parseCustomerSearch("+7 (701) 234")).toEqual({ digits: "7701234", namePattern: null });
  });
  it("без цифр — поиск по имени с экранированием % и _", () => {
    expect(parseCustomerSearch("Ив_а%н")).toEqual({ digits: "", namePattern: "%Ив\\_а\\%н%" });
  });
  it("пустая строка — без фильтра", () => {
    expect(parseCustomerSearch("  ")).toEqual({ digits: "", namePattern: null });
    expect(parseCustomerSearch(undefined)).toEqual({ digits: "", namePattern: null });
  });
});
