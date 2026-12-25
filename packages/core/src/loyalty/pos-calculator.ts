import {
  calculateItemizedCashback,
  type ItemizedCashbackBreakdownItem,
  type MarginGroupCode,
  type MarginGroupOrderItem,
} from "./margin-groups.ts";
import {
  computeMaxDiscountForMinMargin,
  DEFAULT_MIN_MARGIN_PERCENT_BPS,
} from "./margin-protection.ts";

export const DEFAULT_POS_CASHBACK_RATE = 0.03;
export const MAX_POS_DISCOUNT_PERCENT = 0.5;

export { DEFAULT_MIN_MARGIN_PERCENT_BPS };

/**
 * Позиция чека для расчета скидки и кешбэка на кассе: все поля
 * `MarginGroupOrderItem` плюс опциональная себестоимость единицы товара
 * для защиты минимальной маржи (Этап 24). null/undefined = себестоимость
 * неизвестна.
 */
export interface PosOrderItemInput extends MarginGroupOrderItem {
  costCents?: number | null;
}

export interface PosOrderDiscountCalculationInput {
  /**
   * Сумма чека в тенге/центах (целое неотрицательное число).
   */
  totalAmountCents: number;
  /**
   * Запрошенная кассиром сумма скидки (целое неотрицательное число, по умолчанию 0).
   */
  requestedDiscountCents?: number;
  /**
   * Текущий баланс бонусов клиента (целое неотрицательное число).
   */
  memberBalance: number;
  /**
   * Флаг заморозки счета клиента.
   */
  isFrozen: boolean;
  /**
   * Ставка кешбэка (число, по умолчанию 0.03, т.е. 3%).
   */
  cashbackRate?: number;
  /**
   * Позиции чека для потоварного начисления с учётом маржинальных групп
   * (и, опционально, себестоимости для защиты минимальной маржи).
   */
  items?: PosOrderItemInput[];
  /**
   * Минимальная сумма покупки (после скидки) для начисления бонусов.
   * Если не передано в calculatePosOrderDiscountAndCashback, по умолчанию 0
   * для сохранения обратной совместимости.
   */
  minEarnOrderAmountCents?: number;
  /**
   * Переопределения множителей маржинальных групп в базисных пунктах (0..10000).
   */
  multiplierBpsByGroup?: Partial<Record<MarginGroupCode, number>>;
  /**
   * Максимальная доля скидки от суммы чека (0..1). Если не передано —
   * используется MAX_POS_DISCOUNT_PERCENT (обратная совместимость).
   */
  maxDiscountPercent?: number;
  /**
   * Минимальная допустимая валовая маржа при списании бонусов, базисные
   * пункты (0..10000). По умолчанию DEFAULT_MIN_MARGIN_PERCENT_BPS (10%).
   */
  minMarginPercentBps?: number;
}

export interface PosOrderDiscountCalculationResult {
  maxDiscountCents: number;
  appliedDiscountCents: number;
  payableAmountCents: number;
  projectedCashbackCents: number;
  cashbackRate: number;
  minEarnOrderAmountCents: number;
  belowMinEarnThreshold: boolean;
  itemBreakdown: ItemizedCashbackBreakdownItem[];
  /**
   * Прозрачность ограничения по минимальной марже (Этап 24): сколько
   * максимум позволяет списать защита маржи независимо от баланса/лимита
   * списания, и известна ли себестоимость всех позиций чека.
   */
  marginProtection: { marginKnown: boolean; maxDiscountCents: number };
}

/**
 * Расчет скидки и кешбэка для заказа на кассе (POS).
 *
 * Бизнес-правила:
 * - Если isFrozen === true, то maxDiscountCents = 0, appliedDiscountCents = 0.
 * - Если не заморожен: максимальная скидка ограничена 50% от суммы чека:
 *     maxAllowedByFiftyPercent = Math.floor(totalAmountCents * 0.5)
 * - maxDiscountCents = Math.min(memberBalance, maxAllowedByFiftyPercent)
 * - appliedDiscountCents = Math.min(requestedDiscountCents, maxDiscountCents)
 * - payableAmountCents = Math.max(0, totalAmountCents - appliedDiscountCents)
 * - projectedCashbackCents рассчитывается через calculateItemizedCashback
 */
export function calculatePosOrderDiscountAndCashback(
  input: PosOrderDiscountCalculationInput,
): PosOrderDiscountCalculationResult {
  const totalAmountCents = Math.max(0, Math.floor(input.totalAmountCents || 0));
  const requestedDiscountCents = Math.max(
    0,
    Math.floor(input.requestedDiscountCents ?? 0),
  );
  const memberBalance = Math.max(0, Math.floor(input.memberBalance || 0));
  const cashbackRate = input.cashbackRate ?? DEFAULT_POS_CASHBACK_RATE;

  let maxDiscountCents = 0;
  let appliedDiscountCents = 0;
  // По умолчанию (замороженная карта) маржу не считаем — скидка и так 0.
  let marginProtection: { marginKnown: boolean; maxDiscountCents: number } = {
    marginKnown: true,
    maxDiscountCents: 0,
  };

  const maxDiscountPercent = input.maxDiscountPercent ?? MAX_POS_DISCOUNT_PERCENT;

  if (!input.isFrozen) {
    const maxAllowedByDiscountPercent = Math.floor(
      totalAmountCents * maxDiscountPercent,
    );
    const maxAllowedByBalanceAndPercent = Math.min(
      memberBalance,
      maxAllowedByDiscountPercent,
    );

    const marginResult = computeMaxDiscountForMinMargin({
      items: (input.items ?? []).map((item) => ({
        priceCents: item.priceCents,
        quantity: item.quantity,
        costCents: item.costCents,
      })),
      totalAmountCents,
      minMarginPercentBps: input.minMarginPercentBps,
    });
    marginProtection = {
      marginKnown: marginResult.marginKnown,
      maxDiscountCents: marginResult.maxDiscountCents,
    };

    maxDiscountCents = Math.min(maxAllowedByBalanceAndPercent, marginResult.maxDiscountCents);
    appliedDiscountCents = Math.min(requestedDiscountCents, maxDiscountCents);
  }

  const payableAmountCents = Math.max(0, totalAmountCents - appliedDiscountCents);
  // Бизнес-правило: при оплате чека бонусами (списание > 0) кешбэк по этому
  // чеку не начисляется — ноль начислений при оплате бонусами.
  const effectiveCashbackRate = appliedDiscountCents > 0 ? 0 : cashbackRate;
  const itemized = calculateItemizedCashback({
    totalAmountCents,
    payableAmountCents,
    cashbackRate: effectiveCashbackRate,
    items: input.items ?? [],
    minEarnOrderAmountCents: input.minEarnOrderAmountCents ?? 0,
    multiplierBpsByGroup: input.multiplierBpsByGroup,
  });

  return {
    maxDiscountCents,
    appliedDiscountCents,
    payableAmountCents,
    projectedCashbackCents: itemized.pointsEarned,
    cashbackRate,
    minEarnOrderAmountCents: itemized.minEarnOrderAmountCents,
    belowMinEarnThreshold: itemized.belowMinEarnThreshold,
    itemBreakdown: itemized.itemBreakdown,
    marginProtection,
  };
}
