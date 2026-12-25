import { schema, type Db } from "@offerkit/db";
import { sql } from "drizzle-orm";
import { getDayWindow, REPORT_TIME_ZONE } from "../whatsapp/daily-report.ts";

export type DashboardPeriod = "day" | "week" | "month";

export interface DashboardSeriesPoint {
  /** ISO-время начала корзины. */
  bucket: string;
  /** «14:00» для часовых корзин, «22.12» для дневных. */
  label: string;
  earned: number;
  redeemed: number;
}

export interface DashboardMetrics {
  period: DashboardPeriod;
  rangeStart: string;
  rangeEnd: string;
  cards: {
    earned: number;
    redeemed: number;
    outstandingBalance: number;
    activeCustomers: number;
  };
  series: DashboardSeriesPoint[];
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface DashboardWindow {
  start: Date;
  end: Date;
  bucketMs: number;
  bucketCount: number;
}

/**
 * Окно периода (Алматы, UTC+5):
 * day — сегодняшние сутки, 24 часовые корзины;
 * week — последние 7 суток включая сегодня, 7 дневных корзин;
 * month — последние 30 суток включая сегодня, 30 дневных корзин.
 * Чистая функция.
 */
export function buildDashboardWindow(period: DashboardPeriod, now: Date): DashboardWindow {
  const today = getDayWindow(now);
  if (period === "day") {
    return { start: today.start, end: today.end, bucketMs: HOUR_MS, bucketCount: 24 };
  }
  const days = period === "week" ? 7 : 30;
  return {
    start: new Date(today.end.getTime() - days * DAY_MS),
    end: today.end,
    bucketMs: DAY_MS,
    bucketCount: days,
  };
}

/** Подпись корзины в часовом поясе отчётов: «14:00» или «22.12». */
export function formatBucketLabel(bucketStart: Date, bucketMs: number): string {
  if (bucketMs === HOUR_MS) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: REPORT_TIME_ZONE,
      hourCycle: "h23",
      hour: "2-digit",
    }).format(bucketStart);
    return `${parts.padStart(2, "0")}:00`;
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: REPORT_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
  }).formatToParts(bucketStart);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("day")}.${get("month")}`;
}

export interface BucketRow {
  idx: number;
  earned: number;
  redeemed: number;
}

/**
 * Раскладывает агрегированные строки по корзинам; пустые корзины — нули
 * (график без дыр). Строки вне диапазона игнорируются. Чистая функция.
 */
export function fillSeries(window: DashboardWindow, rows: BucketRow[]): DashboardSeriesPoint[] {
  const byIdx = new Map<number, BucketRow>();
  for (const r of rows) {
    if (Number.isInteger(r.idx) && r.idx >= 0 && r.idx < window.bucketCount) byIdx.set(r.idx, r);
  }
  const series: DashboardSeriesPoint[] = [];
  for (let i = 0; i < window.bucketCount; i++) {
    const start = new Date(window.start.getTime() + i * window.bucketMs);
    const row = byIdx.get(i);
    series.push({
      bucket: start.toISOString(),
      label: formatBucketLabel(start, window.bucketMs),
      earned: row ? Math.max(0, Math.round(row.earned)) : 0,
      redeemed: row ? Math.max(0, Math.round(row.redeemed)) : 0,
    });
  }
  return series;
}

function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  const rows = (res as { rows?: T[] } | null)?.rows;
  return rows ?? [];
}

/**
 * Метрики дашборда «Бонусная Система 24». Единицы: 1 бонус = 1 ₸ (целые).
 *
 * - earned: начисления (EARN, delta > 0) минус откаты начислений
 *   (ROLLBACK, delta < 0 — отозванный кешбэк при возврате чека).
 * - redeemed: списания (REDEEM, abs(delta)) минус откаты списаний
 *   (ROLLBACK, delta > 0 — возвращённые при возврате баллы).
 *   Значения по корзине не опускаются ниже 0.
 *   ADJUSTMENT и EXPIRY в earned/redeemed не входят.
 * - outstandingBalance: сумма loyalty_member.balance сейчас (не зависит от
 *   периода, замороженные участники не исключаются).
 * - activeCustomers: уникальные участники с любой транзакцией в периоде.
 *
 * Агрегация целиком в SQL (GROUP BY номер корзины), строки не выгружаются.
 */
export async function getDashboardMetrics(
  db: Db,
  opts: { period: DashboardPeriod; now?: Date },
): Promise<DashboardMetrics> {
  const window = buildDashboardWindow(opts.period, opts.now ?? new Date());
  const t = schema.loyaltyTransaction;
  const bucketSec = window.bucketMs / 1000;
  const inRange = sql`${t.createdAt} >= ${window.start.toISOString()}::timestamptz
    AND ${t.createdAt} < ${window.end.toISOString()}::timestamptz`;

  const [bucketRes, activeRes, balanceRes] = await Promise.all([
    db.execute(sql`
      SELECT floor(extract(epoch FROM (${t.createdAt} - ${window.start.toISOString()}::timestamptz)) / ${bucketSec})::int AS idx,
        COALESCE(SUM(CASE
          WHEN ${t.reason} = 'EARN' AND ${t.delta} > 0 THEN ${t.delta}
          WHEN ${t.reason} = 'ROLLBACK' AND ${t.delta} < 0 THEN ${t.delta}
          ELSE 0 END), 0)::int AS earned,
        COALESCE(SUM(CASE
          WHEN ${t.reason} = 'REDEEM' THEN abs(${t.delta})
          WHEN ${t.reason} = 'ROLLBACK' AND ${t.delta} > 0 THEN -${t.delta}
          ELSE 0 END), 0)::int AS redeemed
      FROM ${t}
      WHERE ${inRange}
      GROUP BY idx
      ORDER BY idx`),
    db.execute(sql`SELECT count(DISTINCT ${t.memberId})::int AS total FROM ${t} WHERE ${inRange}`),
    db.execute(
      sql`SELECT COALESCE(SUM(${schema.loyaltyMember.balance}), 0)::bigint AS total FROM ${schema.loyaltyMember}`,
    ),
  ]);

  const rows = rowsOf<{ idx: number | string; earned: number | string; redeemed: number | string }>(
    bucketRes,
  ).map((r) => ({
    idx: Number(r.idx),
    earned: Number(r.earned),
    redeemed: Number(r.redeemed),
  }));
  const series = fillSeries(window, rows);

  return {
    period: opts.period,
    rangeStart: window.start.toISOString(),
    rangeEnd: window.end.toISOString(),
    cards: {
      earned: series.reduce((s, p) => s + p.earned, 0),
      redeemed: series.reduce((s, p) => s + p.redeemed, 0),
      outstandingBalance: Number(rowsOf<{ total: number | string }>(balanceRes)[0]?.total ?? 0),
      activeCustomers: Number(rowsOf<{ total: number | string }>(activeRes)[0]?.total ?? 0),
    },
    series,
  };
}
