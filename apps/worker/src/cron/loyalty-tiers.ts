import { schema, type Db } from "@offerkit/db";
import { enqueueJob, type JobRegistry } from "@offerkit/core/jobs";
import { evaluateMemberTierDowngrade } from "@offerkit/core/loyalty";
import { logger } from "@offerkit/core/observability";

const log = logger.child({ component: "worker", job: "loyalty-tier-downgrade" });

export const LOYALTY_TIER_DOWNGRADE_JOB = "loyalty.tier.downgrade_sweep";
export const LOYALTY_TIER_DOWNGRADE_INTERVAL_MS = 24 * 60 * 60_000;

/**
 * Ежедневная проверка автопонижения уровня клиента (на один уровень, если
 * начисления за скользящие 12 месяцев опустились ниже порога текущего уровня).
 * Повышение проверяется на каждом чеке (в POS-роутере), а не здесь.
 */
export async function runTierDowngradeSweep(db: Db): Promise<{ checked: number; downgraded: number }> {
  const members = await db.query.loyaltyMember.findMany({
    columns: { id: true, programId: true, currentTierId: true },
  });

  let downgraded = 0;
  for (const member of members) {
    const result = await evaluateMemberTierDowngrade(db, member.id, member.programId);
    if (result?.changed) downgraded++;
  }

  return { checked: members.length, downgraded };
}

export function registerLoyaltyTierDowngradeHandler(registry: JobRegistry, db: Db): void {
  registry.register(LOYALTY_TIER_DOWNGRADE_JOB, async ({ jobId }) => {
    try {
      const result = await runTierDowngradeSweep(db);
      log.info({ jobId, ...result }, "проверка автопонижения уровня завершена");
    } catch (err) {
      log.error({ jobId, err }, "сбой проверки автопонижения уровня");
    }
    await enqueueJob(
      db,
      LOYALTY_TIER_DOWNGRADE_JOB,
      {},
      { runAt: new Date(Date.now() + LOYALTY_TIER_DOWNGRADE_INTERVAL_MS) },
    );
  });
}

/** Читает срок жизни FIFO-партии бонусов (дней) из workspace_setting, по умолчанию 180. */
export async function loadBonusTtlDays(db: Db): Promise<number> {
  const row = await db.query.workspaceSetting.findFirst({
    columns: { bonusTtlDays: true },
    where: (fields, { eq }) => eq(fields.id, schema.WORKSPACE_SETTING_ID),
  });
  return row?.bonusTtlDays ?? 180;
}
