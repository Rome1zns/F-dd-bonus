import { describe, expect, it } from "vitest";
import {
  computeMaxDiscountForMinMargin,
  DEFAULT_MIN_MARGIN_PERCENT_BPS,
} from "./margin-protection.ts";

describe("computeMaxDiscountForMinMargin", () => {
  it("себестоимость неизвестна хотя бы у одной позиции: ограничение не применяется", () => {
    const result = computeMaxDiscountForMinMargin({
      items: [
        { priceCents: 1000, quantity: 2, costCents: 600 },
        { priceCents: 500, quantity: 1, costCents: null },
      ],
      totalAmountCents: 2500,
    });

    expect(result.marginKnown).toBe(false);
    expect(result.maxDiscountCents).toBe(Number.POSITIVE_INFINITY);
    expect(result.totalCostCents).toBe(0);
  });

  it("себестоимость известна у всех позиций: точный расчет максимальной скидки по формуле revenueMin = cost / (1 - minMargin)", () => {
    // totalCostCents = 600*2 = 1200, totalAmountCents = 2000, minMargin = 10%
    // revenueMin = 1200 / 0.9 = 1333.33...
    // maxDiscountCents = floor(2000 - 1333.33...) = 666
    const result = computeMaxDiscountForMinMargin({
      items: [{ priceCents: 1000, quantity: 2, costCents: 600 }],
      totalAmountCents: 2000,
      minMarginPercentBps: DEFAULT_MIN_MARGIN_PERCENT_BPS,
    });

    expect(result.marginKnown).toBe(true);
    expect(result.totalCostCents).toBe(1200);
    expect(result.maxDiscountCents).toBe(666);
  });

  it("сумма чека уже ниже минимально допустимой выручки: максимальная скидка равна 0", () => {
    // totalCostCents = 900, revenueMin = 900 / 0.9 = 1000, totalAmountCents = 950 < 1000
    const result = computeMaxDiscountForMinMargin({
      items: [{ priceCents: 1000, quantity: 1, costCents: 900 }],
      totalAmountCents: 950,
      minMarginPercentBps: 1000,
    });

    expect(result.marginKnown).toBe(true);
    expect(result.maxDiscountCents).toBe(0);
  });

  it("minMarginPercentBps = 0: ограничения по марже нет, максимальная скидка равна всей сумме чека", () => {
    const result = computeMaxDiscountForMinMargin({
      items: [{ priceCents: 1000, quantity: 3, costCents: 950 }],
      totalAmountCents: 3000,
      minMarginPercentBps: 0,
    });

    expect(result.marginKnown).toBe(true);
    expect(result.totalCostCents).toBe(2850);
    expect(result.maxDiscountCents).toBe(3000);
  });

  it("себестоимость нулевая у всех позиций: маржа всегда 100%, максимальная скидка равна всей сумме чека", () => {
    const result = computeMaxDiscountForMinMargin({
      items: [{ priceCents: 1000, quantity: 1, costCents: 0 }],
      totalAmountCents: 1000,
    });

    expect(result.marginKnown).toBe(true);
    expect(result.totalCostCents).toBe(0);
    expect(result.maxDiscountCents).toBe(1000);
  });

  it("totalAmountCents <= 0: максимальная скидка равна 0 без деления на ноль", () => {
    const result = computeMaxDiscountForMinMargin({
      items: [{ priceCents: 1000, quantity: 1, costCents: 600 }],
      totalAmountCents: 0,
    });

    expect(result.marginKnown).toBe(true);
    expect(result.maxDiscountCents).toBe(0);
  });
});
