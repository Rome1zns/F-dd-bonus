import type { Db } from "@offerkit/db";
import { enqueueJob, type JobRegistry } from "@offerkit/core/jobs";
import {
  EXPIRY_WARNING_DAYS_BEFORE,
  runExpiryWarningSweep,
} from "@offerkit/core/loyalty";
import { logger } from "@offerkit/core/observability";
import { createWhatsAppNotificationDispatcher } from "@offerkit/core/whatsapp";

const log = logger.child({ component: "worker", job: "bonus-expiry-warning" });

export const BONUS_EXPIRY_WARNING_JOB = "loyalty.points.expiry_warning";
export const BONUS_EXPIRY_WARNING_INTERVAL_MS = 24 * 60 * 60_000; // раз в сутки

export { EXPIRY_WARNING_DAYS_BEFORE, runExpiryWarningSweep };

export function registerBonusExpiryWarningHandler(registry: JobRegistry, db: Db): void {
  registry.register(BONUS_EXPIRY_WARNING_JOB, async ({ jobId }) => {
    try {
      const dispatcher = createWhatsAppNotificationDispatcher();
      const result = await runExpiryWarningSweep(db, dispatcher);
      log.info({ jobId, ...result }, "проверка предупреждений о сгорании бонусов выполнена");
    } catch (err) {
      log.error({ jobId, err }, "сбой проверки предупреждений о сгорании бонусов");
    }
    await enqueueJob(
      db,
      BONUS_EXPIRY_WARNING_JOB,
      {},
      { runAt: new Date(Date.now() + BONUS_EXPIRY_WARNING_INTERVAL_MS) },
    );
  });
}
