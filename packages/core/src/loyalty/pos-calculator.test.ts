import { describe, expect, it } from "vitest";
import {
  calculatePosOrderDiscountAndCashback,
  DEFAULT_POS_CASHBACK_RATE,
  MAX_POS_DISCOUNT_PERCENT,
} from "./pos-calculator.ts";

describe("calculatePosOrderDiscountAndCashback", () => {
  it("экспортирует константы по умолчанию", () => {
    expect(DEFAULT_POS_CASHBACK_RATE).toBe(0.03);
    expect(MAX_POS_DISCOUNT_PERCENT).toBe(0.5);
  });

  it("обрабатывает чек 0 ₸", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 0,
      requestedDiscountCents: 1000,
      memberBalance: 5000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 0,
      appliedDiscountCents: 0,
      payableAmountCents: 0,
      projectedCashbackCents: 0,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 0 },
    });
  });

  it("обрабатывает чек 10 000 ₸ при балансе 10 000 ₸ (лимит 50% = 5 000 ₸, доплата 5 000 ₸; кешбэк 0, т.к. чек оплачен бонусами — этап 23)", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      requestedDiscountCents: 10000,
      memberBalance: 10000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 5000,
      appliedDiscountCents: 5000,
      payableAmountCents: 5000,
      projectedCashbackCents: 0,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
    });
  });

  it("обрабатывает чек 10 000 ₸ при балансе 2 000 ₸ (лимит 2 000 ₸, доплата 8 000 ₸; кешбэк 0, т.к. чек оплачен бонусами — этап 23)", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      requestedDiscountCents: 5000,
      memberBalance: 2000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 2000,
      appliedDiscountCents: 2000,
      payableAmountCents: 8000,
      projectedCashbackCents: 0,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
    });
  });

  it("замороженная карта (isFrozen: true): скидка 0 ₸ при любом балансе, кешбэк 3% начисляется со всей суммы чека", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      requestedDiscountCents: 5000,
      memberBalance: 10000,
      isFrozen: true,
    });

    expect(result).toEqual({
      maxDiscountCents: 0,
      appliedDiscountCents: 0,
      payableAmountCents: 10000,
      projectedCashbackCents: 300,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 0 },
    });
  });

  it("запрошенная скидка меньше допустимого максимума (списание 1 000 ₸ из доступных 5 000 ₸; кешбэк 0, т.к. чек оплачен бонусами — этап 23)", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      requestedDiscountCents: 1000,
      memberBalance: 5000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 5000,
      appliedDiscountCents: 1000,
      payableAmountCents: 9000,
      projectedCashbackCents: 0,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
    });
  });

  it("запрошенная скидка больше допустимого максимума (запрошено 9 000 ₸ при максимуме 5 000 ₸ -> списывается 5 000 ₸; кешбэк 0 — этап 23)", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      requestedDiscountCents: 9000,
      memberBalance: 5000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 5000,
      appliedDiscountCents: 5000,
      payableAmountCents: 5000,
      projectedCashbackCents: 0,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
    });
  });

  it("по умолчанию requestedDiscountCents равен 0 (клиент не списывает бонусы, но видит maxDiscountCents)", () => {
    const result = calculatePosOrderDiscountAndCashback({
      totalAmountCents: 10000,
      memberBalance: 5000,
      isFrozen: false,
    });

    expect(result).toEqual({
      maxDiscountCents: 5000,
      appliedDiscountCents: 0,
      payableAmountCents: 10000,
      projectedCashbackCents: 300,
      cashbackRate: 0.03,
      minEarnOrderAmountCents: 0,
      belowMinEarnThreshold: false,
      itemBreakdown: [],
      marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
    });
  });

  describe("некруглые суммы и математическое округление Math.round", () => {
    it("обрабатывает чек 1 233 ₸ при балансе 1 000 ₸", () => {
      // 50% от 1233 = Math.floor(616.5) = 616
      // maxDiscount = Math.min(1000, 616) = 616
      // payable = 1233 - 616 = 617
      // кешбэк = 0, т.к. appliedDiscountCents > 0 (чек оплачен бонусами — этап 23)
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 1233,
        requestedDiscountCents: 1000,
        memberBalance: 1000,
        isFrozen: false,
      });

      expect(result).toEqual({
        maxDiscountCents: 616,
        appliedDiscountCents: 616,
        payableAmountCents: 617,
        projectedCashbackCents: 0,
        cashbackRate: 0.03,
        minEarnOrderAmountCents: 0,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
        marginProtection: { marginKnown: true, maxDiscountCents: 1233 },
      });
    });

    it("обрабатывает чек 7 777 ₸ при балансе 3 000 ₸", () => {
      // 50% от 7777 = Math.floor(3888.5) = 3888
      // maxDiscount = Math.min(3000, 3888) = 3000
      // payable = 7777 - 3000 = 4777
      // кешбэк = 0, т.к. appliedDiscountCents > 0 (чек оплачен бонусами — этап 23)
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 7777,
        requestedDiscountCents: 3000,
        memberBalance: 3000,
        isFrozen: false,
      });

      expect(result).toEqual({
        maxDiscountCents: 3000,
        appliedDiscountCents: 3000,
        payableAmountCents: 4777,
        projectedCashbackCents: 0,
        cashbackRate: 0.03,
        minEarnOrderAmountCents: 0,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
        marginProtection: { marginKnown: true, maxDiscountCents: 7777 },
      });
    });

    it("обрабатывает чек 99 ₸ при балансе 100 ₸", () => {
      // 50% от 99 = Math.floor(49.5) = 49
      // maxDiscount = Math.min(100, 49) = 49
      // payable = 99 - 49 = 50
      // кешбэк = 0, т.к. appliedDiscountCents > 0 (чек оплачен бонусами — этап 23)
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 99,
        requestedDiscountCents: 100,
        memberBalance: 100,
        isFrozen: false,
      });

      expect(result).toEqual({
        maxDiscountCents: 49,
        appliedDiscountCents: 49,
        payableAmountCents: 50,
        projectedCashbackCents: 0,
        cashbackRate: 0.03,
        minEarnOrderAmountCents: 0,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
        marginProtection: { marginKnown: true, maxDiscountCents: 99 },
      });
    });
  });

  describe("проверка разных ставок кешбэка (3%, 4%, 5%)", () => {
    it("применяет ставку 3% (0.03)", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 0,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.03,
      });

      expect(result.cashbackRate).toBe(0.03);
      expect(result.projectedCashbackCents).toBe(300);
    });

    it("применяет ставку 4% (0.04), но кешбэк 0, т.к. применена скидка бонусами — этап 23", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.04,
      });

      expect(result.cashbackRate).toBe(0.04);
      expect(result.payableAmountCents).toBe(5000);
      expect(result.projectedCashbackCents).toBe(0);
    });

    it("применяет ставку 5% (0.05) без скидки (appliedDiscountCents = 0)", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 0,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.05,
      });

      expect(result.cashbackRate).toBe(0.05);
      expect(result.payableAmountCents).toBe(10000);
      expect(result.projectedCashbackCents).toBe(500); // 10000 * 0.05 = 500
    });
  });

  describe("защита от некорректных значений", () => {
    it("нормализует отрицательные суммы до 0", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: -1000,
        requestedDiscountCents: -500,
        memberBalance: -200,
        isFrozen: false,
      });

      expect(result).toEqual({
        maxDiscountCents: 0,
        appliedDiscountCents: 0,
        payableAmountCents: 0,
        projectedCashbackCents: 0,
        cashbackRate: 0.03,
        minEarnOrderAmountCents: 0,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
        marginProtection: { marginKnown: true, maxDiscountCents: 0 },
      });
    });

  });

  describe("новое поведение этапа 23: лимит скидки по уровню и нулевой кешбэк при оплате бонусами", () => {
    it("maxDiscountPercent переопределяет лимит 50% (например, 15% для нового лимита списания)", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        maxDiscountPercent: 0.15,
      });

      // 15% от 10000 = 1500
      expect(result.maxDiscountCents).toBe(1500);
      expect(result.appliedDiscountCents).toBe(1500);
      expect(result.payableAmountCents).toBe(8500);
    });

    it("без maxDiscountPercent сохраняется дефолтный лимит 50% (обратная совместимость)", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 9000,
        memberBalance: 9000,
        isFrozen: false,
      });

      expect(result.maxDiscountCents).toBe(5000);
    });

    it("если appliedDiscountCents > 0 (чек оплачен бонусами), кешбэк всегда 0", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.05,
      });

      expect(result.appliedDiscountCents).toBe(5000);
      expect(result.projectedCashbackCents).toBe(0);
    });

    it("нулевой кешбэк при оплате бонусами распространяется на itemBreakdown", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.05,
        items: [
          { sku: "SKU-A", name: "Товар А", quantity: 1, priceCents: 10000, marginGroup: "A" },
        ],
      });

      expect(result.projectedCashbackCents).toBe(0);
      expect(result.itemBreakdown[0]?.pointsEarned).toBe(0);
    });

    it("если скидка не применена (appliedDiscountCents === 0), кешбэк начисляется как обычно", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 0,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.05,
      });

      expect(result.projectedCashbackCents).toBe(500);
    });
  });

  describe("округление дробных значений", () => {
    it("округляет дробные центы вниз", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000.8,
        requestedDiscountCents: 1000.2,
        memberBalance: 5000.9,
        isFrozen: false,
      });

      expect(result).toEqual({
        maxDiscountCents: 5000,
        appliedDiscountCents: 1000,
        payableAmountCents: 9000,
        projectedCashbackCents: 0,
        cashbackRate: 0.03,
        minEarnOrderAmountCents: 0,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
        marginProtection: { marginKnown: true, maxDiscountCents: 10000 },
      });
    });
  });

  describe("этап 24: защита минимальной маржи при списании бонусов", () => {
    it("известная себестоимость: скидка урезается до максимально допустимой по марже (сильнее баланса/лимита)", () => {
      // Товар: цена 10 000 ₸, себестоимость 8 000 ₸ (маржа без скидки 20%).
      // Минимальная маржа 10% -> revenueMin = 8000 / 0.9 = 8888.88 -> maxDiscount = floor(10000 - 8888.88) = 1111.
      // Баланс (5000) и лимит 50% (5000) допускают больше — маржа строже.
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        items: [
          { sku: "SKU-A", name: "Товар А", quantity: 1, priceCents: 10000, costCents: 8000 },
        ],
      });

      expect(result.marginProtection).toEqual({ marginKnown: true, maxDiscountCents: 1111 });
      expect(result.maxDiscountCents).toBe(1111);
      expect(result.appliedDiscountCents).toBe(1111);
      expect(result.payableAmountCents).toBe(8889);
    });

    it("неизвестная себестоимость (хотя бы одна позиция без costCents): ограничение по марже не действует, работает как баланс/лимит", () => {
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 5000,
        memberBalance: 5000,
        isFrozen: false,
        items: [
          // costCents не передан -> себестоимость неизвестна
          { sku: "SKU-A", name: "Товар А", quantity: 1, priceCents: 10000 },
        ],
      });

      expect(result.marginProtection.marginKnown).toBe(false);
      expect(result.marginProtection.maxDiscountCents).toBe(Number.POSITIVE_INFINITY);
      // Ограничения по балансу (5000) и лимиту 50% (5000) — как раньше (этап 23).
      expect(result.maxDiscountCents).toBe(5000);
      expect(result.appliedDiscountCents).toBe(5000);
    });

    it("маржа — самое строгое ограничение из трёх (строже баланса 10000 ₸ и лимита 15% = 1500 ₸)", () => {
      // Товар: цена 10 000 ₸, себестоимость 8 500 ₸ (маржа без скидки 15%).
      // revenueMin = 8500 / 0.9 = 9444.44 -> maxDiscount = floor(10000 - 9444.44) = 555.
      const result = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 2000,
        memberBalance: 10000,
        isFrozen: false,
        maxDiscountPercent: 0.15,
        items: [
          { sku: "SKU-A", name: "Товар А", quantity: 1, priceCents: 10000, costCents: 8500 },
        ],
      });

      expect(result.marginProtection).toEqual({ marginKnown: true, maxDiscountCents: 555 });
      expect(result.maxDiscountCents).toBe(555);
      expect(result.appliedDiscountCents).toBe(555);
    });
  });
});
