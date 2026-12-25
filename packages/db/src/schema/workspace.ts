import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const DEFAULT_WORKSPACE_CURRENCY = "USD";

export const workspaceSetting = pgTable("workspace_setting", {
  /** Singleton row, primary key is a fixed sentinel string. */
  id: text("id").primaryKey(),
  name: text("name").notNull().default("offerkit"),
  defaultCurrency: text("default_currency").notNull().default(DEFAULT_WORKSPACE_CURRENCY),
  defaultTimezone: text("default_timezone").notNull().default("UTC"),
  /** Включена ли ежедневная отправка вечернего отчета владельцу в WhatsApp. */
  dailyReportEnabled: boolean("daily_report_enabled").notNull().default(true),
  /** Номер WhatsApp владельца (E.164, +7XXXXXXXXXX) для вечернего отчета. */
  ownerPhone: text("owner_phone"),
  /** Минимальная сумма покупки (после скидки) для начисления бонусов: по умолчанию 1 000 ₸. */
  minEarnOrderAmountCents: integer("min_earn_order_amount_cents").notNull().default(1000),
  /** Срок жизни FIFO-партии бонусов, дней. */
  bonusTtlDays: integer("bonus_ttl_days").notNull().default(180),
  /** Лимит списания бонусов от суммы чека в базисных пунктах; 1500 = 15%. */
  maxRedemptionPercentBps: integer("max_redemption_percent_bps").notNull().default(1500),
  /** Минимальная допустимая валовая маржа при списании бонусов, базисные пункты; 1000 = 10%. */
  minMarginPercentBps: integer("min_margin_percent_bps").notNull().default(1000),
  /** Порог предупреждения бюджета программы (расход бонусов / выручка), б.п.; 250 = 2.5%. */
  budgetWarningThresholdBps: integer("budget_warning_threshold_bps").notNull().default(250),
  /** Критический порог бюджета программы, б.п.; 300 = 3%. */
  budgetCriticalThresholdBps: integer("budget_critical_threshold_bps").notNull().default(300),
  /** Уровень последнего отправленного владельцу алерта по бюджету (дедупликация в пределах суток). */
  lastBudgetAlertLevel: text("last_budget_alert_level", {
    enum: ["NONE", "WARNING", "CRITICAL"],
  })
    .notNull()
    .default("NONE"),
  /** Дата (ДД.ММ.ГГГГ, Asia/Almaty) последнего отправленного алерта по бюджету. */
  lastBudgetAlertDate: text("last_budget_alert_date"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const WORKSPACE_SETTING_ID = "workspace";
