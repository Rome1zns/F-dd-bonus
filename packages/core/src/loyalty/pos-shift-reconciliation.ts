export interface PosShiftReconciliationInput {
  /** Номер смены кассы */
  shiftNumber: number;
  /** Общая сумма продаж по чекам в базе за смену (в тиынах) */
  dbTotalSalesCents: number;
  /** Сумма скидок бонусами по чекам в базе за смену (в тиынах) */
  dbDiscountCents: number;
  /** Сумма начисленного кешбэка по чекам в базе за смену (в тиынах) */
  dbEarnedPointsCents: number;
  /** Число чеков в базе за смену */
  dbReceiptsCount: number;
  /** Сумма скидок бонусами по данным Z-отчета 1С (в тиынах) */
  oneCDiscountCents: number;
  /** Общая сумма продаж по данным Z-отчета 1С (в тиынах) */
  oneCTotalSalesCents?: number;
  /** Число чеков по данным Z-отчета 1С */
  oneCReceiptsCount?: number;
}

export interface PosShiftReconciliationResult {
  status: "MATCHED" | "DISCREPANCY";
  discountDiscrepancyCents: number;
  salesDiscrepancyCents: number | null;
  isMatched: boolean;
  message: string;
}

/**
 * Финансовая сверка закрытия смены кассы (Z-отчет 1С / ОРП).
 *
 * Сравнивает накопленные данные по списанным бонусным баллам (скидкам) в базе OfferKit
 * с итоговыми данными Z-отчета или ОРП (Отчет о розничных продажах) из 1С:Розница / 1С:УТ.
 */
export function reconcilePosShift(
  input: PosShiftReconciliationInput,
): PosShiftReconciliationResult {
  const discountDiscrepancyCents = Math.abs(
    input.dbDiscountCents - input.oneCDiscountCents,
  );

  const salesDiscrepancyCents =
    input.oneCTotalSalesCents !== undefined
      ? Math.abs(input.dbTotalSalesCents - input.oneCTotalSalesCents)
      : null;

  if (discountDiscrepancyCents === 0) {
    return {
      status: "MATCHED",
      isMatched: true,
      discountDiscrepancyCents: 0,
      salesDiscrepancyCents,
      message: `Смена №${input.shiftNumber} сошлась без расхождений. Сумма скидок бонусами: ${input.oneCDiscountCents} ₸.`,
    };
  }

  return {
    status: "DISCREPANCY",
    isMatched: false,
    discountDiscrepancyCents,
    salesDiscrepancyCents,
    message: `Обнаружено расхождение по смене №${input.shiftNumber}: скидки по чекам базы ${input.dbDiscountCents} ₸ vs данные Z-отчета 1С ${input.oneCDiscountCents} ₸ (разница: ${discountDiscrepancyCents} ₸).`,
  };
}
