/**
 * Мониторинг бюджета программы лояльности (Этап 24): отслеживает отношение
 * расхода бонусов к выручке за текущие календарные сутки (Asia/Almaty) и,
 * при превышении настраиваемых порогов, отправляет владельцу WhatsApp-алерт
 * (с дедупликацией в пределах одних суток и эскалацией WARNING -> CRITICAL).
 */

import { eq, sql } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import { logger } from "../observability/index.ts";
import { buildDailyReportData } from "../whatsapp/daily-report.ts";
import type { WhatsAppNotificationDispatcher } from "../whatsapp/notification-dispatcher.ts";

const log = logger.child({ component: "budget-monitor" });

export type BudgetAlertLevel = "NONE" | "WARNING" | "CRITICAL";

/** Относительная «серьёзность» уровня алерта для сравнения эскалации. */
const ALERT_LEVEL_SEVERITY: Record<BudgetAlertLevel, number> = {
  NONE: 0,
  WARNING: 1,
  CRITICAL: 2,
};

/**
 * Отношение расхода бонусов к выручке в базисных пунктах.
 * Если выручки нет (revenueKzt <= 0) — соотношение не определено, считаем 0
 * (не критично: делить не на что, при нулевой выручке говорить о «перерасходе»
 * бюджета бессмысленно).
 */
export function computeBudgetRatioBps(discountKzt: number, revenueKzt: number): number {
  if (revenueKzt <= 0) return 0;
  return Math.round((discountKzt / revenueKzt) * 10000);
}

/**
 * Определяет уровень алерта по соотношению расхода и настроенным порогам
 * (в базисных пунктах): >= critical -> CRITICAL; >= warning -> WARNING; иначе NONE.
 */
export function resolveBudgetAlertLevel(
  ratioBps: number,
  warningBps: number,
  criticalBps: number,
): BudgetAlertLevel {
  if (ratioBps >= criticalBps) return "CRITICAL";
  if (ratioBps >= warningBps) return "WARNING";
  return "NONE";
}

/**
 * Проверяет соотношение расхода бонусов к выручке за текущие календарные
 * сутки и, при необходимости (эскалация за сегодня), отправляет владельцу
 * WhatsApp-алерт. Никогда не бросает исключений наружу — в случае ошибки
 * логирует и возвращает { level: "NONE", ratioBps: 0, sent: false }.
 */
export async function checkAndMaybeSendBudgetAlert(
  db: Db,
  dispatcher: WhatsAppNotificationDispatcher,
  opts: { now?: Date } = {},
): Promise<{ level: BudgetAlertLevel; ratioBps: number; sent: boolean }> {
  try {
    const data = await buildDailyReportData(db, { now: opts.now });
    const ratioBps = computeBudgetRatioBps(data.totalBonusDiscountKzt, data.totalRevenueKzt);

    const [row] = await db
      .select({
        budgetWarningThresholdBps: schema.workspaceSetting.budgetWarningThresholdBps,
        budgetCriticalThresholdBps: schema.workspaceSetting.budgetCriticalThresholdBps,
        lastBudgetAlertLevel: schema.workspaceSetting.lastBudgetAlertLevel,
        lastBudgetAlertDate: schema.workspaceSetting.lastBudgetAlertDate,
        ownerPhone: schema.workspaceSetting.ownerPhone,
      })
      .from(schema.workspaceSetting)
      .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
      .limit(1);

    const warningBps = row?.budgetWarningThresholdBps ?? 250;
    const criticalBps = row?.budgetCriticalThresholdBps ?? 300;
    const level = resolveBudgetAlertLevel(ratioBps, warningBps, criticalBps);

    // Если последний алерт был не сегодня — считаем, что сегодня алертов ещё не было.
    const effectiveLastLevel: BudgetAlertLevel =
      row?.lastBudgetAlertDate === data.date ? row.lastBudgetAlertLevel : "NONE";

    const shouldSend =
      level !== "NONE" && ALERT_LEVEL_SEVERITY[level] > ALERT_LEVEL_SEVERITY[effectiveLastLevel];

    if (!shouldSend) {
      log.info(
        { level, ratioBps, date: data.date },
        "[Бюджет] Эскалации нет, алерт не отправляется",
      );
      return { level, ratioBps, sent: false };
    }

    const phone = row?.ownerPhone || process.env.OWNER_WHATSAPP_PHONE?.trim() || null;
    if (!phone) {
      log.warn(
        { level, ratioBps, date: data.date },
        "[Бюджет] Нужно отправить алерт, но номер владельца не задан",
      );
      return { level, ratioBps, sent: false };
    }

    const result = await dispatcher.notifyBudgetAlert(phone, {
      level,
      date: data.date,
      ratioPercent: ratioBps / 100,
      totalRevenueKzt: data.totalRevenueKzt,
      totalBonusDiscountKzt: data.totalBonusDiscountKzt,
    });

    if (!result.success) {
      log.warn(
        { level, ratioBps, error: result.error },
        "[Бюджет] Сбой отправки алерта владельцу по бюджету",
      );
      return { level, ratioBps, sent: false };
    }

    await db
      .insert(schema.workspaceSetting)
      .values({
        id: schema.WORKSPACE_SETTING_ID,
        lastBudgetAlertLevel: level,
        lastBudgetAlertDate: data.date,
      })
      .onConflictDoUpdate({
        target: schema.workspaceSetting.id,
        set: {
          lastBudgetAlertLevel: level,
          lastBudgetAlertDate: data.date,
          updatedAt: sql`now()`,
        },
      });

    log.info(
      { level, ratioBps, date: data.date },
      "[Бюджет] Алерт по бюджету бонусной программы отправлен владельцу",
    );
    return { level, ratioBps, sent: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.error({ error }, "[Бюджет] Ошибка проверки/отправки алерта по бюджету");
    return { level: "NONE", ratioBps: 0, sent: false };
  }
}
