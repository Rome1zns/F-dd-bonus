import type { Db } from "@offerkit/db";
import { enqueueJob, type JobRegistry } from "@offerkit/core/jobs";
import { deliverWebhook } from "@offerkit/core/events";
import { expireFifoBatches } from "@offerkit/core/loyalty";
import { bulkGenerateCodes, type BulkCodesPayload } from "@offerkit/core/codes";
import { logger } from "@offerkit/core/observability";
import { registerDailyReportHandler } from "./cron/daily-report.ts";
import { loadBonusTtlDays, registerLoyaltyTierDowngradeHandler } from "./cron/loyalty-tiers.ts";
import { registerBonusExpiryWarningHandler } from "./cron/bonus-expiry-warning.ts";

const log = logger.child({ component: "worker" });

export const LOYALTY_EXPIRE_INTERVAL_MS = 24 * 60 * 60_000;

export function registerWorkerHandlers(registry: JobRegistry, db: Db): void {
  registry.register("webhook.deliver", async ({ jobId, payload }) => {
    const deliveryId = (payload as { deliveryId?: string }).deliveryId;
    if (!deliveryId) {
      log.warn({ jobId }, "webhook.deliver job missing deliveryId");
      return;
    }
    await deliverWebhook(db, { deliveryId });
  });

  registry.register("bulk_codes.generate", async ({ jobId, payload }) => {
    const typed = payload as Partial<BulkCodesPayload>;
    if (!typed.campaignId || typeof typed.count !== "number") {
      log.warn({ jobId }, "bulk_codes.generate job missing campaignId/count");
      return;
    }
    const result = await bulkGenerateCodes(db, {
      campaignId: typed.campaignId,
      count: typed.count,
      discount: typed.discount,
      giftBalance: typed.giftBalance,
    });
    log.info({ jobId, generated: result.generated }, "bulk codes generated");
  });

  registry.register("loyalty.points.expire", async ({ jobId }) => {
    const bonusTtlDays = await loadBonusTtlDays(db);
    const result = await expireFifoBatches(db, new Date(), bonusTtlDays);
    log.info({ jobId, ...result, bonusTtlDays }, "loyalty bonus FIFO batches expired");
    await enqueueJob(
      db,
      "loyalty.points.expire",
      {},
      { runAt: new Date(Date.now() + LOYALTY_EXPIRE_INTERVAL_MS) },
    );
  });

  registerDailyReportHandler(registry, db);
  registerLoyaltyTierDowngradeHandler(registry, db);
  registerBonusExpiryWarningHandler(registry, db);
}
