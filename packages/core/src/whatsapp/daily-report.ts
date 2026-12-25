import { schema, type Db } from "@offerkit/db";
import { and, count, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import pino from "pino";
import { normalizeKzPhone, tryNormalizeKzPhone } from "../phone/kz-normalize.ts";
import type { WhatsAppNotificationDispatcher } from "./notification-dispatcher.ts";
import {
  type DailyReportData,
  formatBalanceReplyMessage,
  formatDailyReportMessage,
  formatUnknownCustomerBalanceMessage,
} from "./templates.ts";

const log = pino({ name: "whatsapp-daily-report" });

/** Часовой пояс отчетов (Алматы, UTC+5, без перехода на летнее время). */
export const REPORT_TIME_ZONE = "Asia/Almaty";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Смещение часового пояса от UTC (мс) в заданный момент времени. */
function getTzOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Границы календарных суток в заданном часовом поясе (по умолчанию Алматы).
 * start включительно, end исключительно (start + 24ч), label = «ДД.ММ.ГГГГ».
 */
export function getDayWindow(
  date: Date,
  tz: string = REPORT_TIME_ZONE,
): { start: Date; end: Date; label: string } {
  const offset = getTzOffsetMs(date, tz);
  const local = new Date(date.getTime() + offset);
  const startLocalMs = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  const start = new Date(startLocalMs - offset);
  const end = new Date(start.getTime() + DAY_MS);
  const dd = String(local.getUTCDate()).padStart(2, "0");
  const mm = String(local.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(local.getUTCFullYear());
  return { start, end, label: `${dd}.${mm}.${yyyy}` };
}

interface RefundRecord {
  refundCashAmountCents?: number;
  pointsRestored?: number;
}

/**
 * Собирает данные вечернего отчета за календарные сутки (Алматы).
 *
 * Единицы: order.amount и order.discountAmount хранятся в тенге
 * (в коде POS они названы «cents», но 1 единица = 1 ₸, 1 бонус = 1 ₸).
 * Выручка = amount - discountAmount (оплата деньгами) по заказам PAID/FULFILLED
 * минус денежная часть частичных возвратов из metadata.refunds.
 * Полностью возвращенные заказы получают статус CANCELED и не учитываются.
 */
export async function buildDailyReportData(
  db: Db,
  opts: { now?: Date } = {},
): Promise<DailyReportData> {
  const { start, end, label } = getDayWindow(opts.now ?? new Date());

  const orders = await db
    .select({
      amount: schema.order.amount,
      discountAmount: schema.order.discountAmount,
      metadata: schema.order.metadata,
    })
    .from(schema.order)
    .where(
      and(
        inArray(schema.order.status, ["PAID", "FULFILLED"]),
        isNull(schema.order.deletedAt),
        gte(schema.order.createdAt, start),
        lt(schema.order.createdAt, end),
      ),
    );

  let revenue = 0;
  let discounts = 0;
  for (const o of orders) {
    let cash = o.amount - o.discountAmount;
    let discount = o.discountAmount;
    const refunds = (o.metadata as Record<string, unknown> | null)?.refunds;
    if (Array.isArray(refunds)) {
      for (const r of refunds as RefundRecord[]) {
        cash -= Number(r.refundCashAmountCents ?? 0);
        discount -= Number(r.pointsRestored ?? 0);
      }
    }
    revenue += Math.max(0, cash);
    discounts += Math.max(0, discount);
  }

  const [newCustomers] = await db
    .select({ value: count() })
    .from(schema.customer)
    .where(
      and(
        isNull(schema.customer.deletedAt),
        gte(schema.customer.createdAt, start),
        lt(schema.customer.createdAt, end),
      ),
    );

  return {
    date: label,
    totalRevenueKzt: revenue,
    totalBonusDiscountKzt: discounts,
    receiptCount: orders.length,
    newCustomersCount: Number(newCustomers?.value ?? 0),
  };
}

export interface DailyReportSettings {
  enabled: boolean;
  ownerPhone: string | null;
}

/** Читает настройки вечернего отчета (по умолчанию: включен, телефон не задан). */
export async function getDailyReportSettings(db: Db): Promise<DailyReportSettings> {
  const [row] = await db
    .select({
      enabled: schema.workspaceSetting.dailyReportEnabled,
      ownerPhone: schema.workspaceSetting.ownerPhone,
    })
    .from(schema.workspaceSetting)
    .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
    .limit(1);
  return { enabled: row?.enabled ?? true, ownerPhone: row?.ownerPhone ?? null };
}

/**
 * Обновляет настройки отчета (upsert singleton-строки).
 * Телефон нормализуется; пустая строка/null сбрасывает номер; неверный номер -> Error.
 */
export async function setDailyReportSettings(
  db: Db,
  patch: { enabled?: boolean; ownerPhone?: string | null },
): Promise<DailyReportSettings> {
  const values: { dailyReportEnabled?: boolean; ownerPhone?: string | null } = {};
  if (patch.enabled !== undefined) values.dailyReportEnabled = patch.enabled;
  if (patch.ownerPhone !== undefined) {
    const raw = patch.ownerPhone?.trim();
    values.ownerPhone = raw ? normalizeKzPhone(raw) : null;
  }

  if (Object.keys(values).length > 0) {
    await db
      .insert(schema.workspaceSetting)
      .values({ id: schema.WORKSPACE_SETTING_ID, ...values })
      .onConflictDoUpdate({
        target: schema.workspaceSetting.id,
        set: { ...values, updatedAt: sql`now()` },
      });
  }
  return getDailyReportSettings(db);
}

export type DailyReportStatus = "SENT" | "DISABLED" | "NO_OWNER_PHONE" | "FAILED";

/**
 * Формирует и отправляет вечерний отчет владельцу. Никогда не бросает исключений.
 * Телефон: настройки workspace, запасной вариант — env OWNER_WHATSAPP_PHONE.
 */
export async function sendDailyReport(
  db: Db,
  dispatcher: WhatsAppNotificationDispatcher,
  opts: { now?: Date; force?: boolean } = {},
): Promise<{ status: DailyReportStatus; text?: string; error?: string }> {
  try {
    const settings = await getDailyReportSettings(db);
    if (!settings.enabled && !opts.force) {
      log.info("[Отчет] Вечерний отчет отключен в настройках, пропуск");
      return { status: "DISABLED" };
    }

    const phone = settings.ownerPhone || process.env.OWNER_WHATSAPP_PHONE?.trim() || null;
    if (!phone) {
      log.warn("[Отчет] Не задан номер владельца, отчет не отправлен");
      return { status: "NO_OWNER_PHONE" };
    }

    const data = await buildDailyReportData(db, { now: opts.now });
    const text = formatDailyReportMessage(data);
    const result = await dispatcher.notifyDailyReport(phone, data);
    if (!result.success) {
      log.warn({ error: result.error }, "[Отчет] Сбой отправки вечернего отчета");
      return { status: "FAILED", text, error: result.error ?? "Не удалось отправить сообщение" };
    }
    log.info({ date: data.date }, "[Отчет] Вечерний отчет отправлен владельцу");
    return { status: "SENT", text };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.error({ error }, "[Отчет] Ошибка формирования/отправки вечернего отчета");
    return { status: "FAILED", error };
  }
}

/** Является ли текст командой «Баланс» («баланс», «Мой баланс!», «balance»...). */
export function isBalanceCommand(text: string): boolean {
  if (typeof text !== "string") return false;
  const cleaned = text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return ["баланс", "мой баланс", "balance", "my balance"].includes(cleaned);
}

/**
 * Обработка входящего WhatsApp-сообщения. Пока поддерживается команда «Баланс».
 * Автоматической регистрации клиентов нет.
 */
export async function handleInboundWhatsAppMessage(
  db: Db,
  msg: { from: string; text: string },
): Promise<{ handled: boolean; reply?: string }> {
  if (!isBalanceCommand(msg.text)) return { handled: false };

  const phone = tryNormalizeKzPhone(msg.from.replace(/@.*$/, ""));
  if (!phone) return { handled: true, reply: formatUnknownCustomerBalanceMessage() };

  const [cust] = await db
    .select({ id: schema.customer.id })
    .from(schema.customer)
    .where(and(eq(schema.customer.phone, phone), isNull(schema.customer.deletedAt)))
    .limit(1);
  if (!cust) return { handled: true, reply: formatUnknownCustomerBalanceMessage() };

  const members = await db
    .select({ balance: schema.loyaltyMember.balance })
    .from(schema.loyaltyMember)
    .where(eq(schema.loyaltyMember.customerId, cust.id));
  const balance = members.reduce((sum, m) => sum + m.balance, 0);
  return { handled: true, reply: formatBalanceReplyMessage(balance) };
}
