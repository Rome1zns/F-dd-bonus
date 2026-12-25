import { and, asc, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import { logger } from "../observability/index.ts";

const log = logger.child({ component: "loyalty-bonus-fifo" });

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const DEFAULT_BONUS_TTL_DAYS = 180;

interface MemberRow {
  id: string;
  balance: number;
}

interface EarnCapacityRow {
  id: string;
  delta: number;
  createdAt: Date;
  allocated: number;
}

/**
 * Возвращает EARN-транзакции участника (expiredAt IS NULL), отсортированные
 * по createdAt asc, вместе с уже выделенной (allocated) суммой из
 * loyaltyBonusAllocation по каждой партии.
 */
async function loadEarnCapacities(tx: Tx, memberId: string): Promise<EarnCapacityRow[]> {
  const rows = (await tx
    .select({
      id: schema.loyaltyTransaction.id,
      delta: schema.loyaltyTransaction.delta,
      createdAt: schema.loyaltyTransaction.createdAt,
      allocated: sql<number>`coalesce(sum(${schema.loyaltyBonusAllocation.amountCents}), 0)::int`,
    })
    .from(schema.loyaltyTransaction)
    .leftJoin(
      schema.loyaltyBonusAllocation,
      eq(schema.loyaltyBonusAllocation.earnTransactionId, schema.loyaltyTransaction.id),
    )
    .where(
      and(
        eq(schema.loyaltyTransaction.memberId, memberId),
        eq(schema.loyaltyTransaction.reason, "EARN"),
        isNull(schema.loyaltyTransaction.expiredAt),
      ),
    )
    .groupBy(
      schema.loyaltyTransaction.id,
      schema.loyaltyTransaction.delta,
      schema.loyaltyTransaction.createdAt,
    )
    .orderBy(asc(schema.loyaltyTransaction.createdAt))) as EarnCapacityRow[];

  return rows;
}

/**
 * Распределяет сумму списания amountCents по старейшим (FIFO) EARN-партиям
 * участника, у которых остаток ёмкости (delta - уже выделено) > 0.
 * Пишет строки в loyaltyBonusAllocation. Выполняется внутри tx.
 *
 * Если суммарной ёмкости не хватает (не должно происходить при корректной
 * проверке баланса выше по стеку) — распределяет сколько есть, без throw.
 */
export async function allocateRedemptionFifo(
  tx: Tx,
  input: { memberId: string; amountCents: number; consumingTransactionId: string },
  _now: Date = new Date(),
): Promise<{ allocatedCents: number }> {
  if (input.amountCents <= 0) {
    return { allocatedCents: 0 };
  }

  const earnRows = await loadEarnCapacities(tx, input.memberId);

  let remainingToAllocate = input.amountCents;
  let allocatedCents = 0;

  for (const row of earnRows) {
    if (remainingToAllocate <= 0) break;
    const capacity = row.delta - row.allocated;
    if (capacity <= 0) continue;

    const take = Math.min(capacity, remainingToAllocate);
    await tx.insert(schema.loyaltyBonusAllocation).values({
      memberId: input.memberId,
      earnTransactionId: row.id,
      consumingTransactionId: input.consumingTransactionId,
      amountCents: take,
    });

    allocatedCents += take;
    remainingToAllocate -= take;
  }

  if (remainingToAllocate > 0) {
    log.warn(
      { memberId: input.memberId, requested: input.amountCents, allocatedCents },
      "FIFO allocation could not cover full redemption amount",
    );
  }

  return { allocatedCents };
}

/**
 * Откатывает ранее сделанные allocation-записи для данной
 * consumingTransactionId в порядке LIFO (от самых новых к старым), пока не
 * восстановлено amountCentsToRestore. Используется при возврате товара,
 * оплаченного бонусами.
 */
export async function reverseAllocationsForTransaction(
  tx: Tx,
  consumingTransactionId: string,
  amountCentsToRestore: number,
): Promise<{ restoredCents: number }> {
  if (amountCentsToRestore <= 0) {
    return { restoredCents: 0 };
  }

  const rows = await tx
    .select()
    .from(schema.loyaltyBonusAllocation)
    .where(eq(schema.loyaltyBonusAllocation.consumingTransactionId, consumingTransactionId))
    .orderBy(desc(schema.loyaltyBonusAllocation.createdAt));

  let remainingToRestore = amountCentsToRestore;
  let restoredCents = 0;

  for (const row of rows) {
    if (remainingToRestore <= 0) break;

    const take = Math.min(row.amountCents, remainingToRestore);
    if (take >= row.amountCents) {
      await tx
        .delete(schema.loyaltyBonusAllocation)
        .where(eq(schema.loyaltyBonusAllocation.id, row.id));
    } else {
      await tx
        .update(schema.loyaltyBonusAllocation)
        .set({ amountCents: row.amountCents - take })
        .where(eq(schema.loyaltyBonusAllocation.id, row.id));
    }

    restoredCents += take;
    remainingToRestore -= take;
  }

  return { restoredCents };
}

/**
 * Честное сгорание бонусных партий (для cron). Для каждой EARN-транзакции с
 * createdAt + ttlDays суток < now и expiredAt IS NULL: remaining = delta -
 * SUM(allocations по этой партии). Если remaining > 0 — списывает remaining
 * с баланса участника (FOR UPDATE), пишет транзакцию reason='EXPIRY' с
 * delta=-remaining. В любом случае помечает earn.expiredAt = now.
 */
export async function expireFifoBatches(
  db: Db,
  now: Date = new Date(),
  ttlDays: number = DEFAULT_BONUS_TTL_DAYS,
): Promise<{ expired: number; totalExpiredCents: number }> {
  const cutoff = new Date(now.getTime() - ttlDays * 24 * 60 * 60 * 1000);

  const candidates = await db
    .select({ id: schema.loyaltyTransaction.id, memberId: schema.loyaltyTransaction.memberId })
    .from(schema.loyaltyTransaction)
    .where(
      and(
        eq(schema.loyaltyTransaction.reason, "EARN"),
        isNull(schema.loyaltyTransaction.expiredAt),
        lt(schema.loyaltyTransaction.createdAt, cutoff),
      ),
    )
    .orderBy(asc(schema.loyaltyTransaction.createdAt))
    .limit(1000);

  let expired = 0;
  let totalExpiredCents = 0;

  for (const candidate of candidates) {
    await db.transaction(async (tx) => {
      const [earnRow] = await tx
        .select()
        .from(schema.loyaltyTransaction)
        .where(eq(schema.loyaltyTransaction.id, candidate.id))
        .limit(1);
      if (!earnRow || earnRow.expiredAt !== null) return;

      const [allocRow] = await tx
        .select({
          allocated: sql<number>`coalesce(sum(${schema.loyaltyBonusAllocation.amountCents}), 0)::int`,
        })
        .from(schema.loyaltyBonusAllocation)
        .where(eq(schema.loyaltyBonusAllocation.earnTransactionId, earnRow.id));

      const allocated = allocRow?.allocated ?? 0;
      const remaining = earnRow.delta - allocated;

      if (remaining > 0) {
        const [member] = (await tx
          .select()
          .from(schema.loyaltyMember)
          .where(eq(schema.loyaltyMember.id, earnRow.memberId))
          .limit(1)
          .for("update")) as MemberRow[];

        if (member) {
          const newBalance = member.balance - remaining;
          await tx.insert(schema.loyaltyTransaction).values({
            memberId: member.id,
            delta: -remaining,
            balanceAfter: newBalance,
            reason: "EXPIRY",
            note: `expired batch ${earnRow.id}`,
          });
          await tx
            .update(schema.loyaltyMember)
            .set({ balance: newBalance, updatedAt: now })
            .where(eq(schema.loyaltyMember.id, member.id));

          totalExpiredCents += remaining;
        }
      }

      await tx
        .update(schema.loyaltyTransaction)
        .set({ expiredAt: now })
        .where(eq(schema.loyaltyTransaction.id, earnRow.id));
    });
    expired++;
  }

  log.info({ expired, totalExpiredCents }, "loyalty FIFO batches expired");
  return { expired, totalExpiredCents };
}
