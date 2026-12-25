import { describe, expect, it } from "vitest";
import { reconcilePosShift } from "./pos-shift-reconciliation.ts";

describe("reconcilePosShift", () => {
  it("смена сошлась идеально (MATCHED): равенство скидок", () => {
    const result = reconcilePosShift({
      shiftNumber: 42,
      dbTotalSalesCents: 1500000,
      dbDiscountCents: 120000,
      dbEarnedPointsCents: 45000,
      dbReceiptsCount: 85,
      oneCDiscountCents: 120000,
      oneCTotalSalesCents: 1500000,
      oneCReceiptsCount: 85,
    });

    expect(result).toEqual({
      status: "MATCHED",
      isMatched: true,
      discountDiscrepancyCents: 0,
      salesDiscrepancyCents: 0,
      message: "Смена №42 сошлась без расхождений. Сумма скидок бонусами: 120000 ₸.",
    });
  });

  it("смена с расхождением (DISCREPANCY): скидки в 1С больше, чем в базе", () => {
    const result = reconcilePosShift({
      shiftNumber: 15,
      dbTotalSalesCents: 800000,
      dbDiscountCents: 50000,
      dbEarnedPointsCents: 24000,
      dbReceiptsCount: 40,
      oneCDiscountCents: 65000,
      oneCTotalSalesCents: 800000,
      oneCReceiptsCount: 40,
    });

    expect(result).toEqual({
      status: "DISCREPANCY",
      isMatched: false,
      discountDiscrepancyCents: 15000,
      salesDiscrepancyCents: 0,
      message:
        "Обнаружено расхождение по смене №15: скидки по чекам базы 50000 ₸ vs данные Z-отчета 1С 65000 ₸ (разница: 15000 ₸).",
    });
  });

  it("смена с расхождением (DISCREPANCY): скидки в 1С меньше, чем в базе", () => {
    const result = reconcilePosShift({
      shiftNumber: 16,
      dbTotalSalesCents: 500000,
      dbDiscountCents: 30000,
      dbEarnedPointsCents: 15000,
      dbReceiptsCount: 25,
      oneCDiscountCents: 28000,
    });

    expect(result).toEqual({
      status: "DISCREPANCY",
      isMatched: false,
      discountDiscrepancyCents: 2000,
      salesDiscrepancyCents: null,
      message:
        "Обнаружено расхождение по смене №16: скидки по чекам базы 30000 ₸ vs данные Z-отчета 1С 28000 ₸ (разница: 2000 ₸).",
    });
  });

  it("смена с нулевыми скидками (только кешбэк): равенство скидок 0 и 0 -> MATCHED", () => {
    const result = reconcilePosShift({
      shiftNumber: 7,
      dbTotalSalesCents: 300000,
      dbDiscountCents: 0,
      dbEarnedPointsCents: 9000,
      dbReceiptsCount: 15,
      oneCDiscountCents: 0,
      oneCTotalSalesCents: 300000,
      oneCReceiptsCount: 15,
    });

    expect(result).toEqual({
      status: "MATCHED",
      isMatched: true,
      discountDiscrepancyCents: 0,
      salesDiscrepancyCents: 0,
      message: "Смена №7 сошлась без расхождений. Сумма скидок бонусами: 0 ₸.",
    });
  });

  it("дополнительная проверка расхождения общей выручки (salesDiscrepancyCents), если передана", () => {
    // В базе 1 000 000 ₸, в 1С 1 050 000 ₸. Скидки сошлись.
    const result = reconcilePosShift({
      shiftNumber: 99,
      dbTotalSalesCents: 1000000,
      dbDiscountCents: 40000,
      dbEarnedPointsCents: 30000,
      dbReceiptsCount: 50,
      oneCDiscountCents: 40000,
      oneCTotalSalesCents: 1050000,
      oneCReceiptsCount: 52,
    });

    expect(result).toEqual({
      status: "MATCHED",
      isMatched: true,
      discountDiscrepancyCents: 0,
      salesDiscrepancyCents: 50000,
      message: "Смена №99 сошлась без расхождений. Сумма скидок бонусами: 40000 ₸.",
    });
  });

  it("расхождение выручки отсутствует (null), если oneCTotalSalesCents не передан", () => {
    const result = reconcilePosShift({
      shiftNumber: 101,
      dbTotalSalesCents: 500000,
      dbDiscountCents: 10000,
      dbEarnedPointsCents: 15000,
      dbReceiptsCount: 20,
      oneCDiscountCents: 10000,
    });

    expect(result.salesDiscrepancyCents).toBeNull();
  });
});
