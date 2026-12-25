import { describe, expect, it } from "vitest";
import {
  computeRollingEarnedPoints,
  DEFAULT_TIER_DEFINITIONS,
  nextTierDown,
  resolveTierForPoints,
  TIER_ROLLING_WINDOW_DAYS,
} from "./customer-tiers.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("customer-tiers: DEFAULT_TIER_DEFINITIONS", () => {
  it("содержит 3 уровня с ожидаемыми порогами и ставками", () => {
    expect(DEFAULT_TIER_DEFINITIONS).toHaveLength(3);
    expect(DEFAULT_TIER_DEFINITIONS.map((t) => t.code)).toEqual(["GUEST", "REGULAR", "FRIEND"]);
    expect(DEFAULT_TIER_DEFINITIONS[0]?.thresholdPoints).toBe(0);
    expect(DEFAULT_TIER_DEFINITIONS[1]?.thresholdPoints).toBe(10000);
    expect(DEFAULT_TIER_DEFINITIONS[2]?.thresholdPoints).toBe(40000);
    expect(TIER_ROLLING_WINDOW_DAYS).toBe(365);
  });
});

describe("computeRollingEarnedPoints", () => {
  const now = new Date("2026-12-23T00:00:00.000Z");

  it("суммирует только EARN-транзакции внутри окна", () => {
    const transactions = [
      { delta: 100, reason: "EARN", createdAt: new Date(now.getTime() - 10 * DAY_MS) },
      { delta: 50, reason: "EARN", createdAt: new Date(now.getTime() - 100 * DAY_MS) },
      { delta: -30, reason: "REDEEM", createdAt: new Date(now.getTime() - 5 * DAY_MS) },
      { delta: 200, reason: "ADJUSTMENT", createdAt: new Date(now.getTime() - 5 * DAY_MS) },
    ];
    expect(computeRollingEarnedPoints(transactions, now)).toBe(150);
  });

  it("исключает EARN-транзакции старше окна (365 дней по умолчанию)", () => {
    const transactions = [
      { delta: 1000, reason: "EARN", createdAt: new Date(now.getTime() - 400 * DAY_MS) },
      { delta: 300, reason: "EARN", createdAt: new Date(now.getTime() - 364 * DAY_MS) },
    ];
    expect(computeRollingEarnedPoints(transactions, now)).toBe(300);
  });

  it("поддерживает кастомный windowDays", () => {
    const transactions = [
      { delta: 10, reason: "EARN", createdAt: new Date(now.getTime() - 5 * DAY_MS) },
      { delta: 20, reason: "EARN", createdAt: new Date(now.getTime() - 40 * DAY_MS) },
    ];
    expect(computeRollingEarnedPoints(transactions, now, 30)).toBe(10);
  });

  it("возвращает 0 при отсутствии EARN-транзакций", () => {
    expect(computeRollingEarnedPoints([], now)).toBe(0);
  });
});

describe("resolveTierForPoints", () => {
  const tiers = [
    { threshold: 0, sortOrder: 1, name: "GUEST" },
    { threshold: 10000, sortOrder: 2, name: "REGULAR" },
    { threshold: 40000, sortOrder: 3, name: "FRIEND" },
  ];

  it("возвращает самый низкий уровень при 0 баллов", () => {
    expect(resolveTierForPoints(tiers, 0).name).toBe("GUEST");
  });

  it("возвращает уровень ровно на границе порога", () => {
    expect(resolveTierForPoints(tiers, 10000).name).toBe("REGULAR");
    expect(resolveTierForPoints(tiers, 40000).name).toBe("FRIEND");
  });

  it("возвращает уровень чуть ниже порога следующего уровня", () => {
    expect(resolveTierForPoints(tiers, 9999).name).toBe("GUEST");
    expect(resolveTierForPoints(tiers, 39999).name).toBe("REGULAR");
  });

  it("возвращает высший уровень при превышении максимального порога", () => {
    expect(resolveTierForPoints(tiers, 1_000_000).name).toBe("FRIEND");
  });

  it("не зависит от порядка элементов во входном массиве", () => {
    const [t0, t1, t2] = tiers;
    if (!t0 || !t1 || !t2) throw new Error("Missing tier fixtures");
    const shuffled = [t2, t0, t1];
    expect(resolveTierForPoints(shuffled, 15000).name).toBe("REGULAR");
  });
});

describe("nextTierDown", () => {
  const tiers = [
    { sortOrder: 1, name: "GUEST" },
    { sortOrder: 2, name: "REGULAR" },
    { sortOrder: 3, name: "FRIEND" },
  ];

  it("возвращает уровень на одну ступень ниже", () => {
    const [, regular, friend] = tiers;
    if (!regular || !friend) throw new Error("Missing tier fixtures");
    expect(nextTierDown(tiers, friend).name).toBe("REGULAR");
    expect(nextTierDown(tiers, regular).name).toBe("GUEST");
  });

  it("на самом нижнем уровне остаётся на месте", () => {
    const [guest] = tiers;
    if (!guest) throw new Error("Missing tier fixtures");
    expect(nextTierDown(tiers, guest).name).toBe("GUEST");
  });
});
