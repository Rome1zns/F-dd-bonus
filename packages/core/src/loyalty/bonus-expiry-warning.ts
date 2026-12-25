import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import { logger } from "../observability/index.ts";
import {
  REPORT_TIME_ZONE,
  type WhatsAppNotificationDispatcher,
} from "../whatsapp/index.ts";

const log = logger.child({ component: "loyalty", module: "bonus-expiry-warning" });

export const EXPIRY_WARNING_DAYS_BEFORE = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Форматирует дату сгорания партии в формате ДД.ММ.ГГГГ в часовом поясе Алматы. */
function formatExpiresAtLabel(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: REPORT_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")}`;
}

interface ExpiryCandidateRow {
  id: string;
  memberId: string;
  delta: number;
  expiresAt: Date | null;
}

/**
 * Ежедневная проверка приближающегося сгорания партий бонусов: находит
 * EARN-транзакции, которые сгорят через 14 дней (EXPIRY_WARNING_DAYS_BEFORE),
 * и один раз предупреждает клиента в WhatsApp. Повторных предупреждений по
 * одной и той же партии не бывает — после обработки проставляется
 * expiryWarnedAt, независимо от того, отправили ли реально сообщение.
 */
export async function runExpiryWarningSweep(
  db: Db,
  dispatcher: WhatsAppNotificationDispatcher,
  now: Date = new Date(),
): Promise<{ checked: number; warned: number }> {
  const windowEnd = new Date(now.getTime() + EXPIRY_WARNING_DAYS_BEFORE * DAY_MS);

  const candidates = (await db
    .select({
      id: schema.loyaltyTransaction.id,
      memberId: schema.loyaltyTransaction.memberId,
      delta: schema.loyaltyTransaction.delta,
      expiresAt: schema.loyaltyTransaction.expiresAt,
    })
    .from(schema.loyaltyTransaction)
    .where(
      and(
        eq(schema.loyaltyTransaction.reason, "EARN"),
        isNull(schema.loyaltyTransaction.expiredAt),
        isNull(schema.loyaltyTransaction.expiryWarnedAt),
        sql`${schema.loyaltyTransaction.expiresAt} IS NOT NULL`,
        gt(schema.loyaltyTransaction.expiresAt, now),
        lte(schema.loyaltyTransaction.expiresAt, windowEnd),
      ),
    )
    .limit(500)) as ExpiryCandidateRow[];

  let warned = 0;

  for (const candidate of candidates) {
    try {
      const [allocRow] = await db
        .select({
          allocated: sql<number>`coalesce(sum(${schema.loyaltyBonusAllocation.amountCents}), 0)::int`,
        })
        .from(schema.loyaltyBonusAllocation)
        .where(eq(schema.loyaltyBonusAllocation.earnTransactionId, candidate.id));

      const allocated = allocRow?.allocated ?? 0;
      const remaining = candidate.delta - allocated;

      if (remaining > 0 && candidate.expiresAt) {
        const [member] = await db
          .select({ customerId: schema.loyaltyMember.customerId })
          .from(schema.loyaltyMember)
          .where(eq(schema.loyaltyMember.id, candidate.memberId))
          .limit(1);

        let customer: { name: string | null; phone: string | null } | undefined;
        if (member) {
          [customer] = await db
            .select({ name: schema.customer.name, phone: schema.customer.phone })
            .from(schema.customer)
            .where(and(eq(schema.customer.id, member.customerId), isNull(schema.customer.deletedAt)))
            .limit(1);
        }

        if (customer?.phone) {
          const daysLeft = Math.max(
            1,
            Math.ceil((candidate.expiresAt.getTime() - now.getTime()) / DAY_MS),
          );
          dispatcher.notifyExpiryWarningAsync(customer.phone, {
            customerName: customer.name ?? undefined,
            amountKzt: remaining,
            daysLeft,
            expiresAtLabel: formatExpiresAtLabel(candidate.expiresAt),
          });
          warned++;
        } else {
          log.warn(
            { transactionId: candidate.id, memberId: candidate.memberId },
            "клиент не найден или без телефона — предупреждение о сгорании бонусов не отправлено",
          );
        }
      }

      await db
        .update(schema.loyaltyTransaction)
        .set({ expiryWarnedAt: now })
        .where(eq(schema.loyaltyTransaction.id, candidate.id));
    } catch (err) {
      log.error(
        { transactionId: candidate.id, err },
        "сбой обработки партии при проверке сгорания бонусов",
      );
    }
  }

  log.info({ checked: candidates.length, warned }, "проверка предупреждений о сгорании бонусов завершена");
  return { checked: candidates.length, warned };
}
