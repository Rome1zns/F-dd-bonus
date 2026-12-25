import { describe, expect, it } from "vitest";
import {
  calculateItemizedCashback,
  DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS,
  EXCLUDED_CATEGORY_KEYWORDS,
  getMarginGroupMultiplier,
  isExcludedByCategoryOrName,
  isMarginGroupCode,
  MARGIN_GROUP_CODES,
  MARGIN_GROUP_DEFINITIONS,
  resolveEffectiveMarginGroup,
} from "./margin-groups.ts";
import { calculatePosOrderDiscountAndCashback } from "./pos-calculator.ts";

describe("margin-groups", () => {
  it("экспортирует константы и определения всех 4 групп (А/Б/В/Г)", () => {
    expect(DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS).toBe(1000);
    expect(MARGIN_GROUP_CODES).toEqual(["A", "B", "C", "D"]);
    expect(EXCLUDED_CATEGORY_KEYWORDS.length).toBeGreaterThan(0);

    expect(MARGIN_GROUP_DEFINITIONS.A.multiplierBps).toBe(10000);
    expect(MARGIN_GROUP_DEFINITIONS.B.multiplierBps).toBe(7000);
    expect(MARGIN_GROUP_DEFINITIONS.C.multiplierBps).toBe(4000);
    expect(MARGIN_GROUP_DEFINITIONS.D.multiplierBps).toBe(0);
    expect(MARGIN_GROUP_DEFINITIONS.D.isExclusion).toBe(true);
  });

  it("валидирует коды маржинальных групп", () => {
    expect(isMarginGroupCode("A")).toBe(true);
    expect(isMarginGroupCode("B")).toBe(true);
    expect(isMarginGroupCode("C")).toBe(true);
    expect(isMarginGroupCode("D")).toBe(true);
    expect(isMarginGroupCode("E")).toBe(false);
    expect(isMarginGroupCode("a")).toBe(false);
  });

  it("определяет авто-исключения по категории и названию (регистронезависимо)", () => {
    expect(isExcludedByCategoryOrName("Уценённый товар", "Тонометр")).toBe(true);
    expect(isExcludedByCategoryOrName("Медтехника", "Акция: Ингалятор")).toBe(true);
    expect(isExcludedByCategoryOrName("Распродажа", null)).toBe(true);
    expect(isExcludedByCategoryOrName("Clearance", "Item")).toBe(true);
    expect(isExcludedByCategoryOrName("Promo", "Bandage")).toBe(true);
    expect(isExcludedByCategoryOrName("SALE", "Mask")).toBe(true);
    expect(isExcludedByCategoryOrName("Ортопедия", "Корсет")).toBe(false);
    expect(isExcludedByCategoryOrName(null, null)).toBe(false);
  });

  it("resolveEffectiveMarginGroup принудительно возвращает D при авто-исключении", () => {
    expect(
      resolveEffectiveMarginGroup({
        assignedGroup: "A",
        category: "Уценённый товар",
        name: "Тонометр",
      }),
    ).toBe("D");

    expect(
      resolveEffectiveMarginGroup({
        assignedGroup: "B",
        category: "Ортопедия",
        name: "Бандаж — АКЦИЯ дня",
      }),
    ).toBe("D");

    expect(
      resolveEffectiveMarginGroup({
        assignedGroup: "C",
        category: "Расходники",
        name: "Перчатки",
      }),
    ).toBe("C");

    expect(
      resolveEffectiveMarginGroup({
        assignedGroup: undefined,
        category: "Медтехника",
        name: "Стетоскоп",
      }),
    ).toBe("A");
  });

  it("getMarginGroupMultiplier поддерживает переопределения в bps", () => {
    expect(getMarginGroupMultiplier("A")).toBe(1);
    expect(getMarginGroupMultiplier("B")).toBe(0.7);
    expect(getMarginGroupMultiplier("C")).toBe(0.4);
    expect(getMarginGroupMultiplier("D")).toBe(0);

    expect(getMarginGroupMultiplier("B", { B: 8500 })).toBe(0.85);
    expect(getMarginGroupMultiplier("A", { A: 12000 })).toBe(1);
    expect(getMarginGroupMultiplier("C", { C: -500 })).toBe(0);
  });

  describe("calculateItemizedCashback", () => {
    it("обратная совместимость без items", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 10000,
        payableAmountCents: 8000,
        cashbackRate: 0.03,
        items: [],
      });

      expect(result).toEqual({
        pointsEarned: 240,
        minEarnOrderAmountCents: 1000,
        belowMinEarnThreshold: false,
        itemBreakdown: [],
      });
    });

    it("не начисляет бонусы при покупке ниже порога 1 000 ₸", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 999,
        payableAmountCents: 999,
        cashbackRate: 0.05,
        items: [
          {
            sku: "SKU-1",
            name: "Бинт",
            quantity: 1,
            priceCents: 999,
            marginGroup: "A",
          },
        ],
      });

      expect(result.belowMinEarnThreshold).toBe(true);
      expect(result.pointsEarned).toBe(0);
      expect(result.minEarnOrderAmountCents).toBe(1000);
      expect(result.itemBreakdown[0]?.pointsEarned).toBe(0);
      expect(result.itemBreakdown[0]?.payableLineCents).toBe(999);
    });

    it("начисляет бонусы на границе порога ровно 1 000 ₸", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 1000,
        payableAmountCents: 1000,
        cashbackRate: 0.03,
        items: [
          {
            sku: "SKU-1",
            name: "Термометр",
            quantity: 1,
            priceCents: 1000,
            marginGroup: "A",
          },
        ],
      });

      expect(result.belowMinEarnThreshold).toBe(false);
      expect(result.pointsEarned).toBe(30);
    });

    it("смешанная корзина из всех 4 групп (А/Б/В/Г)", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 40000,
        payableAmountCents: 40000,
        cashbackRate: 0.05,
        items: [
          { sku: "A1", name: "Тонометр", quantity: 1, priceCents: 10000, marginGroup: "A" },
          { sku: "B1", name: "Бандаж", quantity: 1, priceCents: 10000, marginGroup: "B" },
          { sku: "C1", name: "Расходник", quantity: 1, priceCents: 10000, marginGroup: "C" },
          { sku: "D1", name: "Уценённый тест", quantity: 1, priceCents: 10000, marginGroup: "D" },
        ],
      });

      // A: 10000 * 0.05 * 1.0 = 500
      // B: 10000 * 0.05 * 0.7 = 350
      // C: 10000 * 0.05 * 0.4 = 200
      // D: 0
      // Total: 1050
      expect(result.pointsEarned).toBe(1050);
      expect(result.itemBreakdown.map((i) => i.pointsEarned)).toEqual([500, 350, 200, 0]);
      expect(result.itemBreakdown.map((i) => i.isExcluded)).toEqual([false, false, false, true]);
    });

    it("пропорционально распределяет скидку между строками с сохранением точной суммы", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 3000,
        payableAmountCents: 1001,
        cashbackRate: 0.03,
        items: [
          { sku: "1", name: "Товар 1", quantity: 1, priceCents: 1000, marginGroup: "A" },
          { sku: "2", name: "Товар 2", quantity: 1, priceCents: 1000, marginGroup: "A" },
          { sku: "3", name: "Товар 3", quantity: 1, priceCents: 1000, marginGroup: "A" },
        ],
      });

      const sumPayable = result.itemBreakdown.reduce((acc, i) => acc + i.payableLineCents, 0);
      expect(sumPayable).toBe(1001);
      // 333 + 333 + 335 = 1001
      expect(result.itemBreakdown.map((i) => i.payableLineCents)).toEqual([333, 333, 335]);
    });

    it("если все позиции исключены (группа D или категория «уценённый»), итог строго 0", () => {
      const result = calculateItemizedCashback({
        totalAmountCents: 15000,
        payableAmountCents: 15000,
        cashbackRate: 0.05,
        items: [
          {
            sku: "X1",
            name: "Глюкометр",
            category: "Уценённый товар",
            quantity: 1,
            priceCents: 10000,
            marginGroup: "A",
          },
          {
            sku: "X2",
            name: "Ланцеты по акции",
            quantity: 1,
            priceCents: 5000,
            marginGroup: "B",
          },
        ],
      });

      expect(result.pointsEarned).toBe(0);
      expect(result.itemBreakdown.every((i) => i.marginGroup === "D" && i.isExcluded)).toBe(true);
    });
  });

  describe("интеграция с calculatePosOrderDiscountAndCashback", () => {
    it("учитывает порог minEarnOrderAmountCents и позиции корзины", () => {
      const res = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 10000,
        requestedDiscountCents: 2000,
        memberBalance: 5000,
        isFrozen: false,
        cashbackRate: 0.05,
        minEarnOrderAmountCents: 1000,
        items: [
          { sku: "A1", name: "Ортопедия", quantity: 1, priceCents: 5000, marginGroup: "A" },
          { sku: "C1", name: "Расходник", quantity: 1, priceCents: 5000, marginGroup: "C" },
        ],
      });

      // payable = 8000 -> each line gets 4000
      // Но appliedDiscountCents > 0 (чек оплачен бонусами), поэтому кешбэк не
      // начисляется — бизнес-правило этапа 23.
      expect(res.payableAmountCents).toBe(8000);
      expect(res.projectedCashbackCents).toBe(0);
      expect(res.belowMinEarnThreshold).toBe(false);
      expect(res.minEarnOrderAmountCents).toBe(1000);
      expect(res.itemBreakdown).toHaveLength(2);
    });

    it("обнуляет кешбэк, если после списания бонусов сумма к оплате ниже minEarnOrderAmountCents", () => {
      const res = calculatePosOrderDiscountAndCashback({
        totalAmountCents: 1500,
        requestedDiscountCents: 750,
        memberBalance: 1000,
        isFrozen: false,
        cashbackRate: 0.05,
        minEarnOrderAmountCents: 1000,
        items: [{ sku: "A1", name: "Маска", quantity: 1, priceCents: 1500, marginGroup: "A" }],
      });

      expect(res.payableAmountCents).toBe(750);
      expect(res.belowMinEarnThreshold).toBe(true);
      expect(res.projectedCashbackCents).toBe(0);
    });
  });
});
