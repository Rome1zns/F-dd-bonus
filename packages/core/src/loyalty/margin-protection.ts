/**
 * Защита минимальной валовой маржи при списании бонусов (Этап 24).
 *
 * Правило: при списании бонусов на чеке итоговая выручка (сумма чека за вычетом
 * скидки бонусами) не должна опускаться ниже уровня, при котором валовая маржа
 * (margin = (revenue - cost) / revenue) становится меньше настраиваемого минимума
 * (по умолчанию 10%). Если себестоимость хотя бы одной позиции чека неизвестна
 * (costCents == null/undefined), ограничение не применяется — считаем, что
 * маржа неизвестна, и не блокируем списание (marginKnown = false).
 */

export const DEFAULT_MIN_MARGIN_PERCENT_BPS = 1000; // 10%

export interface MarginProtectionItem {
  priceCents: number;
  quantity: number;
  /** null/undefined = себестоимость неизвестна. */
  costCents?: number | null;
}

export interface MarginProtectionInput {
  items: MarginProtectionItem[];
  totalAmountCents: number;
  /** Базисные пункты; по умолчанию DEFAULT_MIN_MARGIN_PERCENT_BPS. */
  minMarginPercentBps?: number;
}

export interface MarginProtectionResult {
  /** Максимально допустимая скидка бонусами, сохраняющая минимальную маржу. Infinity, если marginKnown=false. */
  maxDiscountCents: number;
  /** false, если хотя бы у одной позиции чека неизвестна costCents — в этом случае ограничение НЕ применяется. */
  marginKnown: boolean;
  totalCostCents: number;
}

export function computeMaxDiscountForMinMargin(
  input: MarginProtectionInput,
): MarginProtectionResult {
  const { items, totalAmountCents } = input;
  const minMarginPercentBps = input.minMarginPercentBps ?? DEFAULT_MIN_MARGIN_PERCENT_BPS;

  const marginKnown = items.every(
    (item) => item.costCents !== null && item.costCents !== undefined,
  );

  if (!marginKnown) {
    return {
      maxDiscountCents: Number.POSITIVE_INFINITY,
      marginKnown: false,
      totalCostCents: 0,
    };
  }

  const totalCostCents = items.reduce(
    (sum, item) => sum + (item.costCents ?? 0) * item.quantity,
    0,
  );

  // Нечего списывать — скидка не может быть положительной.
  if (totalAmountCents <= 0) {
    return {
      maxDiscountCents: 0,
      marginKnown: true,
      totalCostCents,
    };
  }

  // Себестоимость нулевая/неположительная — маржа 100% при любой скидке,
  // деление не требуется.
  if (totalCostCents <= 0) {
    return {
      maxDiscountCents: totalAmountCents,
      marginKnown: true,
      totalCostCents,
    };
  }

  // minMarginPercentBps <= 0 -> ограничения по марже нет.
  if (minMarginPercentBps <= 0) {
    return {
      maxDiscountCents: totalAmountCents,
      marginKnown: true,
      totalCostCents,
    };
  }

  const marginFraction = minMarginPercentBps / 10000;

  // Требование маржи >= 100% недостижимо при положительной себестоимости.
  if (marginFraction >= 1) {
    return {
      maxDiscountCents: 0,
      marginKnown: true,
      totalCostCents,
    };
  }

  const revenueMin = totalCostCents / (1 - marginFraction);
  const maxDiscountCents = Math.max(0, Math.floor(totalAmountCents - revenueMin));

  return {
    maxDiscountCents,
    marginKnown: true,
    totalCostCents,
  };
}
