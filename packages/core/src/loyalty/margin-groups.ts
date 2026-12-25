import { schema } from "@offerkit/db";

export const MARGIN_GROUP_CODES = schema.MARGIN_GROUP_CODES;
export type MarginGroupCode = (typeof MARGIN_GROUP_CODES)[number];

export const DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS = 1000;

export const EXCLUDED_CATEGORY_KEYWORDS = [
  "уцен",
  "акци",
  "распродаж",
  "скидк",
  "дисконт",
  "promo",
  "clearance",
  "sale",
] as const;

export interface MarginGroupDefinition {
  code: MarginGroupCode;
  label: string;
  description: string;
  multiplierBps: number;
  multiplier: number;
  isExclusion: boolean;
  sortOrder: number;
}

export const MARGIN_GROUP_DEFINITIONS: Record<MarginGroupCode, MarginGroupDefinition> = {
  A: {
    code: "A",
    label: "А — Высокомаржинальные",
    description: "Высокомаржинальная медтехника и ортопедия (×1.0)",
    multiplierBps: 10000,
    multiplier: 1,
    isExclusion: false,
    sortOrder: 1,
  },
  B: {
    code: "B",
    label: "Б — Стандартные",
    description: "Стандартный ассортимент (×0.7)",
    multiplierBps: 7000,
    multiplier: 0.7,
    isExclusion: false,
    sortOrder: 2,
  },
  C: {
    code: "C",
    label: "В — Низкомаржинальные",
    description: "Низкомаржинальные товары и расходники (×0.4)",
    multiplierBps: 4000,
    multiplier: 0.4,
    isExclusion: false,
    sortOrder: 3,
  },
  D: {
    code: "D",
    label: "Г — Исключения",
    description: "Уценённый товар и акционные позиции (×0.0, бонусы не начисляются)",
    multiplierBps: 0,
    multiplier: 0,
    isExclusion: true,
    sortOrder: 4,
  },
};

export interface MarginGroupOrderItem {
  sku?: string;
  name: string;
  category?: string | null;
  quantity: number;
  priceCents: number;
  marginGroup?: MarginGroupCode;
}

export interface ItemizedCashbackBreakdownItem {
  sku: string | null;
  name: string;
  quantity: number;
  lineTotalCents: number;
  payableLineCents: number;
  marginGroup: MarginGroupCode;
  multiplier: number;
  isExcluded: boolean;
  pointsEarned: number;
}

export interface ItemizedCashbackInput {
  totalAmountCents: number;
  payableAmountCents: number;
  cashbackRate: number;
  items: MarginGroupOrderItem[];
  minEarnOrderAmountCents?: number;
  multiplierBpsByGroup?: Partial<Record<MarginGroupCode, number>>;
}

export interface ItemizedCashbackResult {
  pointsEarned: number;
  minEarnOrderAmountCents: number;
  belowMinEarnThreshold: boolean;
  itemBreakdown: ItemizedCashbackBreakdownItem[];
}

export function isMarginGroupCode(value: string): value is MarginGroupCode {
  return (MARGIN_GROUP_CODES as readonly string[]).includes(value);
}

/**
 * Регистронезависимая проверка категории и названия товара на попадание в исключения
 * (уценка, акция, распродажа, скидка, дисконт, promo, clearance, sale).
 */
export function isExcludedByCategoryOrName(
  category?: string | null,
  name?: string | null,
): boolean {
  const haystack = `${category ?? ""} ${name ?? ""}`.toLowerCase();
  if (!haystack.trim()) return false;
  return EXCLUDED_CATEGORY_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

/**
 * Определяет итоговую маржинальную группу товара:
 * - если категория или название попадают под исключение — строго `'D'`;
 * - иначе если назначена валидная группа `'A' | 'B' | 'C' | 'D'` — она;
 * - иначе по умолчанию `'A'`.
 */
export function resolveEffectiveMarginGroup(input: {
  assignedGroup?: string | null;
  category?: string | null;
  name?: string | null;
}): MarginGroupCode {
  if (isExcludedByCategoryOrName(input.category, input.name)) {
    return "D";
  }
  if (input.assignedGroup && isMarginGroupCode(input.assignedGroup)) {
    return input.assignedGroup;
  }
  return "A";
}

/**
 * Возвращает множитель начисления бонусов в диапазоне 0..1.
 * Если передан `multiplierBpsByGroup`, использует переопределение в базисных пунктах (0..10000).
 */
export function getMarginGroupMultiplier(
  code: MarginGroupCode,
  multiplierBpsByGroup?: Partial<Record<MarginGroupCode, number>>,
): number {
  const rawBps = multiplierBpsByGroup?.[code] ?? MARGIN_GROUP_DEFINITIONS[code].multiplierBps;
  const clampedBps = Math.max(0, Math.min(10000, Math.round(rawBps)));
  return clampedBps / 10000;
}

/**
 * Потоварный расчёт начисляемого кешбэка с учётом маржинальных групп,
 * авто-исключений по категории/названию и минимальной суммы покупки.
 */
export function calculateItemizedCashback(input: ItemizedCashbackInput): ItemizedCashbackResult {
  const payableAmountCents = Math.max(0, Math.floor(input.payableAmountCents || 0));
  const minEarnOrderAmountCents = Math.max(
    0,
    Math.floor(input.minEarnOrderAmountCents ?? DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS),
  );
  const cashbackRate = Math.max(0, input.cashbackRate || 0);
  const belowMinEarnThreshold = payableAmountCents < minEarnOrderAmountCents;

  if (input.items.length === 0) {
    return {
      pointsEarned: belowMinEarnThreshold ? 0 : Math.round(payableAmountCents * cashbackRate),
      minEarnOrderAmountCents,
      belowMinEarnThreshold,
      itemBreakdown: [],
    };
  }

  const normalizedLines = input.items.map((item) => {
    const quantity = Math.max(0, Math.floor(item.quantity || 0));
    const unitPrice = Math.max(0, Math.floor(item.priceCents || 0));
    return {
      item,
      quantity,
      lineTotalCents: unitPrice * quantity,
    };
  });

  const sumLineTotals = normalizedLines.reduce((acc, line) => acc + line.lineTotalCents, 0);

  let allocatedSoFar = 0;
  let totalRawPoints = 0;

  const itemBreakdown: ItemizedCashbackBreakdownItem[] = normalizedLines.map((line, index) => {
    let payableLineCents = 0;
    if (sumLineTotals > 0) {
      if (index === normalizedLines.length - 1) {
        payableLineCents = Math.max(0, payableAmountCents - allocatedSoFar);
      } else {
        payableLineCents = Math.floor((payableAmountCents * line.lineTotalCents) / sumLineTotals);
        allocatedSoFar += payableLineCents;
      }
    }

    const marginGroup = resolveEffectiveMarginGroup({
      assignedGroup: line.item.marginGroup,
      category: line.item.category,
      name: line.item.name,
    });
    const multiplier = getMarginGroupMultiplier(marginGroup, input.multiplierBpsByGroup);
    const isExcluded = marginGroup === "D" || multiplier === 0;
    const rawPoints = isExcluded ? 0 : payableLineCents * cashbackRate * multiplier;

    if (!belowMinEarnThreshold && !isExcluded) {
      totalRawPoints += rawPoints;
    }

    return {
      sku: line.item.sku ?? null,
      name: line.item.name,
      quantity: line.quantity,
      lineTotalCents: line.lineTotalCents,
      payableLineCents,
      marginGroup,
      multiplier,
      isExcluded,
      pointsEarned: belowMinEarnThreshold || isExcluded ? 0 : Math.round(rawPoints),
    };
  });

  const pointsEarned = belowMinEarnThreshold ? 0 : Math.round(totalRawPoints);

  return {
    pointsEarned,
    minEarnOrderAmountCents,
    belowMinEarnThreshold,
    itemBreakdown,
  };
}
