import { describe, expect, it } from "vitest";
import {
  calculateItemizedCashback,
  calculateItemizedCashbackRevoke,
  calculatePosOrderDiscountAndCashback,
  calculatePosOrderRefund,
  computeBudgetRatioBps,
  computeMaxDiscountForMinMargin,
  computeRollingEarnedPoints,
  DEFAULT_TIER_DEFINITIONS,
  MARGIN_GROUP_DEFINITIONS,
  nextTierDown,
  resolveBudgetAlertLevel,
  resolveTierForPoints,
} from "./index.ts";

describe("Сквозной приёмочный тест жизненного цикла программы лояльности", () => {
  const defaultMultipliers = {
    A: MARGIN_GROUP_DEFINITIONS.A.multiplierBps,
    B: MARGIN_GROUP_DEFINITIONS.B.multiplierBps,
    C: MARGIN_GROUP_DEFINITIONS.C.multiplierBps,
    D: MARGIN_GROUP_DEFINITIONS.D.multiplierBps,
  };

  const tiers = DEFAULT_TIER_DEFINITIONS.map((def) => ({
    id: def.code,
    name: def.name,
    threshold: def.thresholdPoints,
    earnMultiplier: def.earnRateBps,
    sortOrder: def.sortOrder,
  }));

  it("1. Покупка и начисление: маржинальные группы A/B/C/D, мин. чек 1000 ₸ и ставки уровней (2% / 3% / 5%)", () => {
    const items = [
      { sku: "SKU-A", name: "Витамины A", quantity: 1, priceCents: 10_000, marginGroup: "A" as const },
      { sku: "SKU-B", name: "Крем B", quantity: 1, priceCents: 10_000, marginGroup: "B" as const },
      { sku: "SKU-C", name: "Прибор C", quantity: 1, priceCents: 10_000, marginGroup: "C" as const },
      { sku: "SKU-D", name: "Тест-полоски D", quantity: 1, priceCents: 10_000, marginGroup: "D" as const },
    ];
    const totalAmountCents = 40_000;

    // Уровень «Гость» (2%): A=200, B=140, C=80, D=0 -> 420
    const guestEarn = calculateItemizedCashback({
      totalAmountCents,
      payableAmountCents: totalAmountCents,
      cashbackRate: 0.02,
      minEarnOrderAmountCents: 1000,
      multiplierBpsByGroup: defaultMultipliers,
      items,
    });
    expect(guestEarn.belowMinEarnThreshold).toBe(false);
    expect(guestEarn.itemBreakdown.map((i) => i.pointsEarned)).toEqual([200, 140, 80, 0]);
    expect(guestEarn.pointsEarned).toBe(420);

    // Уровень «Постоянный клиент» (3%): A=300, B=210, C=120, D=0 -> 630
    const regularEarn = calculateItemizedCashback({
      totalAmountCents,
      payableAmountCents: totalAmountCents,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 1000,
      multiplierBpsByGroup: defaultMultipliers,
      items,
    });
    expect(regularEarn.pointsEarned).toBe(630);

    // Уровень «Друг Доктора» (5%): A=500, B=350, C=200, D=0 -> 1050
    const friendEarn = calculateItemizedCashback({
      totalAmountCents,
      payableAmountCents: totalAmountCents,
      cashbackRate: 0.05,
      minEarnOrderAmountCents: 1000,
      multiplierBpsByGroup: defaultMultipliers,
      items,
    });
    expect(friendEarn.pointsEarned).toBe(1050);

    // Чек ниже минимального порога 1000 ₸ -> 0 бонусов
    const belowMin = calculateItemizedCashback({
      totalAmountCents: 999,
      payableAmountCents: 999,
      cashbackRate: 0.05,
      minEarnOrderAmountCents: 1000,
      multiplierBpsByGroup: defaultMultipliers,
      items: [{ sku: "SKU-SMALL", name: "Бинт", quantity: 1, priceCents: 999, marginGroup: "A" }],
    });
    expect(belowMin.belowMinEarnThreshold).toBe(true);
    expect(belowMin.pointsEarned).toBe(0);
  });

  it("2. Повышение и понижение уровня по скользящему окну 365 дней", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    const withinWindow = new Date("2026-06-01T12:00:00Z");
    const outsideWindow = new Date("2025-11-01T12:00:00Z");

    const txs = [
      { delta: 50_000, reason: "EARN", createdAt: outsideWindow }, // не входит в 365 дней
      { delta: 12_000, reason: "EARN", createdAt: withinWindow },
      { delta: 5_000, reason: "REDEEM", createdAt: withinWindow }, // не EARN
    ];

    const rolling = computeRollingEarnedPoints(txs, now);
    expect(rolling).toBe(12_000);

    const currentTier = resolveTierForPoints(tiers, rolling);
    expect(currentTier.name).toBe("Постоянный клиент");

    const friendTier = resolveTierForPoints(tiers, 45_000);
    expect(friendTier.name).toBe("Друг Доктора");

    // Мягкое понижение на 1 ступень
    expect(nextTierDown(tiers, friendTier).name).toBe("Постоянный клиент");
    expect(nextTierDown(tiers, currentTier).name).toBe("Гость");
    const guestTier = tiers[0];
    if (!guestTier) throw new Error("Missing guest tier fixture");
    expect(nextTierDown(tiers, guestTier).name).toBe("Гость");
  });

  it("3. Списание: лимит 15%, защита мин. маржи 10%, правило «ноль начислений при оплате бонусами»", () => {
    // Пример 1: лимит 15% ограничивает скидку до 1500 ₸, при оплате бонусами кешбэк = 0
    const calcWithRedeem = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10_000,
      requestedDiscountCents: 5_000,
      memberBalance: 5_000,
      isFrozen: false,
      cashbackRate: 0.05,
      maxDiscountPercent: 0.15,
      minEarnOrderAmountCents: 1000,
      minMarginPercentBps: 1000,
      multiplierBpsByGroup: defaultMultipliers,
      items: [
        {
          sku: "SKU-A",
          name: "Витамины A",
          quantity: 1,
          priceCents: 10_000,
          costCents: 5_000,
          marginGroup: "A",
        },
      ],
    });
    expect(calcWithRedeem.maxDiscountCents).toBe(1_500);
    expect(calcWithRedeem.appliedDiscountCents).toBe(1_500);
    expect(calcWithRedeem.payableAmountCents).toBe(8_500);
    expect(calcWithRedeem.projectedCashbackCents).toBe(0);

    // Пример 2: защита минимальной маржи 10% при себестоимости 8100 ₸ и цене 10 000 ₸
    // revenueMin = 8100 / 0.9 = 9000 -> maxDiscount = 1000 (строже, чем 15% = 1500)
    const marginCheck = computeMaxDiscountForMinMargin({
      totalAmountCents: 10_000,
      minMarginPercentBps: 1000,
      items: [{ priceCents: 10_000, quantity: 1, costCents: 8_100 }],
    });
    expect(marginCheck.marginKnown).toBe(true);
    expect(marginCheck.maxDiscountCents).toBe(1_000);

    const calcMarginLimited = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10_000,
      requestedDiscountCents: 1_500,
      memberBalance: 5_000,
      isFrozen: false,
      cashbackRate: 0.03,
      maxDiscountPercent: 0.15,
      minMarginPercentBps: 1000,
      items: [
        {
          sku: "SKU-LOW-MARGIN",
          name: "Аппарат",
          quantity: 1,
          priceCents: 10_000,
          costCents: 8_100,
          marginGroup: "C",
        },
      ],
    });
    expect(calcMarginLimited.maxDiscountCents).toBe(1_000);
    expect(calcMarginLimited.appliedDiscountCents).toBe(1_000);
    expect(calcMarginLimited.projectedCashbackCents).toBe(0);
  });

  it("4. Бюджет программы: NONE < 2.5%, WARNING ≥ 2.5%, CRITICAL ≥ 3.0%", () => {
    const ratioNone = computeBudgetRatioBps(24_000, 1_000_000); // 2.40%
    expect(ratioNone).toBe(240);
    expect(resolveBudgetAlertLevel(ratioNone, 250, 300)).toBe("NONE");

    const ratioWarn = computeBudgetRatioBps(25_000, 1_000_000); // 2.50%
    expect(ratioWarn).toBe(250);
    expect(resolveBudgetAlertLevel(ratioWarn, 250, 300)).toBe("WARNING");

    const ratioCrit = computeBudgetRatioBps(30_000, 1_000_000); // 3.00%
    expect(ratioCrit).toBe(300);
    expect(resolveBudgetAlertLevel(ratioCrit, 250, 300)).toBe("CRITICAL");
  });

  it("5. Возврат: бонусы не восстанавливаются (pointsToRestore === 0), возврат D не снимает кешбэк за A", () => {
    // Полный/частичный возврат чека с бонусной скидкой: pointsToRestore всегда 0
    const refund = calculatePosOrderRefund({
      orderTotalAmountCents: 10_000,
      orderDiscountCents: 1_500,
      orderPointsEarned: 0,
      returnAmountCents: 10_000,
    });
    expect(refund.pointsToRestore).toBe(0);
    expect(refund.refundCashAmountCents).toBe(8_500);
    expect(refund.isFullRefund).toBe(true);
    expect(refund.remainingOrderAmountCents).toBe(0);

    // Позиционный возврат: чек из товара A (кешбэк 500) и товара D (кешбэк 0)
    const itemBreakdown = [
      {
        sku: "SKU-A",
        name: "Витамины A",
        quantity: 1,
        lineTotalCents: 10_000,
        payableLineCents: 10_000,
        marginGroup: "A" as const,
        multiplier: 1,
        isExcluded: false,
        pointsEarned: 500,
      },
      {
        sku: "SKU-D",
        name: "Исключение D",
        quantity: 1,
        lineTotalCents: 10_000,
        payableLineCents: 10_000,
        marginGroup: "D" as const,
        multiplier: 0,
        isExcluded: true,
        pointsEarned: 0,
      },
    ];

    const revokeD = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "SKU-D", name: "Исключение D", quantity: 1 }],
      previouslyRevokedBySku: {},
    });
    expect(revokeD.itemized).toBe(true);
    expect(revokeD.cashbackToRevoke).toBe(0);
    expect(revokeD.revokedBySku["SKU-D"]).toBe(0);

    const revokeA = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "SKU-A", name: "Витамины A", quantity: 1 }],
      previouslyRevokedBySku: revokeD.revokedBySku,
    });
    expect(revokeA.itemized).toBe(true);
    expect(revokeA.cashbackToRevoke).toBe(500);
    expect(revokeA.revokedBySku["SKU-A"]).toBe(500);
  });
});
