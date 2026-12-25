import type { Db } from "@offerkit/db";
import { enqueueJob, type JobRegistry } from "@offerkit/core/jobs";
import { logger } from "@offerkit/core/observability";
import { sendDailyReport, WhatsAppNotificationDispatcher } from "@offerkit/core/whatsapp";

const log = logger.child({ component: "worker", job: "daily-report" });

export const DAILY_REPORT_JOB = "whatsapp.daily_report";

/** Алматы — UTC+5 без перехода на летнее время. */
const ALMATY_OFFSET_HOURS = 5;
/** Час отправки отчёта по времени Алматы. */
const REPORT_HOUR_LOCAL = 19;

/**
 * Ближайшие 19:00 по Алматы (14:00 UTC), строго после `now` либо в сам момент 19:00 — завтра.
 */
export function nextReportRunAt(now: Date): Date {
  const utcHour = REPORT_HOUR_LOCAL - ALMATY_OFFSET_HOURS;
  const candidate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour, 0, 0, 0),
  );
  if (candidate.getTime() <= now.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  return candidate;
}

export function registerDailyReportHandler(
  registry: JobRegistry,
  db: Db,
  dispatcher: WhatsAppNotificationDispatcher = new WhatsAppNotificationDispatcher(),
): void {
  registry.register(DAILY_REPORT_JOB, async ({ jobId }) => {
    try {
      const result = await sendDailyReport(db, dispatcher);
      log.info({ jobId, status: result.status, error: result.error }, "вечерний отчёт обработан");
    } catch (err) {
      log.error({ jobId, err }, "сбой отправки вечернего отчёта");
    }
    // Следующий запуск планируем всегда, даже при сбое/выключенном тумблере.
    await enqueueJob(db, DAILY_REPORT_JOB, {}, { runAt: nextReportRunAt(new Date()) });
  });
}
