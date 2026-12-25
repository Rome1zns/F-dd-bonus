import { and, eq, gte } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type { Tx, Db };

// ---------------------------------------------------------------------------
// Определения уровней по умолчанию
// ---------------------------------------------------------------------------

export interface TierDefinition {
  code: "GUEST" | "REGULAR" | "FRIEND";
  name: string;
  thresholdPoints: number;
  earnRateBps: number;
  sortOrder: number;
}

export const DEFAULT_TIER_DEFINITIONS: TierDefinition[] = [
  { code: "GUEST", name: "Гость", thresholdPoints: 0, earnRateBps: 200, sortOrder: 1 },
  { code: "REGULAR", name: "Постоянный клиент", thresholdPoints: 10000, earnRateBps: 300, sortOrder: 2 },
  { code: "FRIEND", name: "Друг Доктора", thresholdPoints: 40000, earnRateBps: 500, sortOrder: 3 },
];

export const TIER_ROLLING_WINDOW_DAYS = 365;

// ---------------------------------------------------------------------------
// getOrCreateDefaultTiers
// ---------------------------------------------------------------------------

/**
 * Возвращает все уровни программы, отсортированные по sortOrder.
 * Если какого-то имени из DEFAULT_TIER_DEFINITIONS среди существующих
 * строк нет — создаёт недостающие строки loyaltyTier.
 */
export async function getOrCreateDefaultTiers(
  tx: Tx,
  programId: string,
): Promise<schema.SelectLoyaltyTier[]> {
  const existing = await tx
    .select()
    .from(schema.loyaltyTier)
    .where(eq(schema.loyaltyTier.programId, programId));

  const existingNames = new Set(existing.map((t) => t.name));
  const missing = DEFAULT_TIER_DEFINITIONS.filter((def) => !existingNames.has(def.name));

  if (missing.length > 0) {
    await tx.insert(schema.loyaltyTier).values(
      missing.map((def) => ({
        programId,
        name: def.name,
        threshold: def.thresholdPoints,
        earnMultiplier: def.earnRateBps,
        sortOrder: def.sortOrder,
      })),
    );
  }

  const all =
    missing.length > 0
      ? await tx
          .select()
          .from(schema.loyaltyTier)
          .where(eq(schema.loyaltyTier.programId, programId))
      : existing;

  return [...all].sort((a, b) => a.sortOrder - b.sortOrder);
}

// ---------------------------------------------------------------------------
// Чистые функции
// ---------------------------------------------------------------------------

/**
 * Сумма delta всех транзакций с reason === 'EARN', чья createdAt попадает
 * в скользящее окно [now - windowDays, now].
 */
export function computeRollingEarnedPoints(
  transactions: Array<{ delta: number; reason: string; createdAt: Date }>,
  now: Date,
  windowDays: number = TIER_ROLLING_WINDOW_DAYS,
): number {
  const windowStart = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
  let sum = 0;
  for (const t of transactions) {
    if (t.reason !== "EARN") continue;
    if (t.createdAt < windowStart || t.createdAt > now) continue;
    sum += t.delta;
  }
  return sum;
}

/**
 * Находит уровень с максимальным threshold <= rollingPoints среди tiers.
 */
export function resolveTierForPoints<T extends { threshold: number; sortOrder: number }>(
  tiers: T[],
  rollingPoints: number,
): T {
  if (tiers.length === 0) {
    throw new Error("resolveTierForPoints: tiers is empty");
  }
  const sorted = [...tiers].sort((a, b) => a.sortOrder - b.sortOrder);
  let chosen = sorted[0] as T;
  for (const t of sorted) {
    if (t.threshold <= rollingPoints) chosen = t;
    else break;
  }
  return chosen;
}

/**
 * Уровень на один sortOrder ниже currentTier среди tiers; если currentTier
 * самый низкий (по sortOrder) — возвращает его же.
 */
export function nextTierDown<T extends { sortOrder: number }>(tiers: T[], currentTier: T): T {
  const sorted = [...tiers].sort((a, b) => a.sortOrder - b.sortOrder);
  const idx = sorted.findIndex((t) => t.sortOrder === currentTier.sortOrder);
  if (idx <= 0) return currentTier;
  return sorted[idx - 1] as T;
}

/**
 * Абсолютная ставка кешбэка уровня в bps (loyaltyTier.earnMultiplier
 * используется как абсолютная ставка, а не как множитель).
 */
export function getTierEarnRateBps(tier: { earnMultiplier: number }): number {
  return tier.earnMultiplier;
}

// ---------------------------------------------------------------------------
// evaluateMemberTierUpgrade / evaluateMemberTierDowngrade
// ---------------------------------------------------------------------------

async function loadRollingEarnTransactions(tx: Tx, memberId: string, now: Date) {
  const windowStart = new Date(now.getTime() - TIER_ROLLING_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  return tx
    .select({
      delta: schema.loyaltyTransaction.delta,
      reason: schema.loyaltyTransaction.reason,
      createdAt: schema.loyaltyTransaction.createdAt,
    })
    .from(schema.loyaltyTransaction)
    .where(
      and(
        eq(schema.loyaltyTransaction.memberId, memberId),
        gte(schema.loyaltyTransaction.createdAt, windowStart),
      ),
    );
}

/**
 * Загружает EARN-транзакции участника за 365 дней, считает rollingPoints,
 * резолвит целевой уровень; если targetTier.sortOrder > текущего (или
 * currentTierId ещё не задан) — обновляет loyaltyMember.currentTierId.
 * Выполняется внутри переданной транзакции tx.
 */
export async function evaluateMemberTierUpgrade(
  tx: Tx,
  member: { id: string; currentTierId: string | null },
  programId: string,
  now: Date = new Date(),
): Promise<{ changed: boolean; tier: schema.SelectLoyaltyTier }> {
  const tiers = await getOrCreateDefaultTiers(tx, programId);
  const transactions = await loadRollingEarnTransactions(tx, member.id, now);
  const rollingPoints = computeRollingEarnedPoints(transactions, now);
  const targetTier = resolveTierForPoints(tiers, rollingPoints);

  const currentTier = member.currentTierId
    ? (tiers.find((t) => t.id === member.currentTierId) ?? null)
    : null;

  const shouldUpdate =
    !currentTier || targetTier.sortOrder > currentTier.sortOrder || !member.currentTierId;

  if (!shouldUpdate) {
    return { changed: false, tier: currentTier };
  }

  // Если уровень не задан и rollingPoints не хватает ни на один уровень
  // выше Гостя — resolveTierForPoints уже вернёт самый низкий уровень
  // (sortOrder минимальный), так что отдельная ветка не нужна.
  if (currentTier && targetTier.id === currentTier.id) {
    return { changed: false, tier: currentTier };
  }

  await tx
    .update(schema.loyaltyMember)
    .set({ currentTierId: targetTier.id, updatedAt: new Date() })
    .where(eq(schema.loyaltyMember.id, member.id));

  return { changed: true, tier: targetTier };
}

/**
 * Для cron: если rollingPoints участника < threshold его текущего уровня —
 * понижает ровно на один уровень (nextTierDown), иначе не трогает.
 * Открывает db.transaction внутри.
 */
export async function evaluateMemberTierDowngrade(
  db: Db,
  memberId: string,
  programId: string,
  now: Date = new Date(),
): Promise<{ changed: boolean; tier: schema.SelectLoyaltyTier } | null> {
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({
        id: schema.loyaltyMember.id,
        currentTierId: schema.loyaltyMember.currentTierId,
      })
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, memberId))
      .limit(1)
      .for("update");

    if (!member) return null;

    const tiers = await getOrCreateDefaultTiers(tx, programId);
    const currentTier = member.currentTierId
      ? (tiers.find((t) => t.id === member.currentTierId) ?? null)
      : null;

    if (!currentTier) {
      return { changed: false, tier: tiers[0] as schema.SelectLoyaltyTier };
    }

    const transactions = await loadRollingEarnTransactions(tx, member.id, now);
    const rollingPoints = computeRollingEarnedPoints(transactions, now);

    if (rollingPoints >= currentTier.threshold) {
      return { changed: false, tier: currentTier };
    }

    const lowerTier = nextTierDown(tiers, currentTier);
    if (lowerTier.id === currentTier.id) {
      return { changed: false, tier: currentTier };
    }

    await tx
      .update(schema.loyaltyMember)
      .set({ currentTierId: lowerTier.id, updatedAt: new Date() })
      .where(eq(schema.loyaltyMember.id, member.id));

    return { changed: true, tier: lowerTier };
  });
}
