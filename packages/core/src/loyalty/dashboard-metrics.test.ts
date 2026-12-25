import type { Db } from "@offerkit/db";
import { describe, expect, it, vi } from "vitest";
import {
  buildDashboardWindow,
  fillSeries,
  formatBucketLabel,
  getDashboardMetrics,
} from "./dashboard-metrics.ts";

const NOW = new Date("2026-12-22T09:30:00Z"); // 14:30 Алматы

describe("buildDashboardWindow", () => {
  it("day: сутки Алматы, 24 часа", () => {
    const w = buildDashboardWindow("day", NOW);
    expect(w.start.toISOString()).toBe("2026-12-21T19:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-22T19:00:00.000Z");
    expect(w.bucketCount).toBe(24);
  });
  it("week: 7 суток включая сегодня", () => {
    const w = buildDashboardWindow("week", NOW);
    expect(w.start.toISOString()).toBe("2026-12-15T19:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-22T19:00:00.000Z");
    expect(w.bucketCount).toBe(7);
  });
  it("month: 30 суток", () => {
    const w = buildDashboardWindow("month", NOW);
    expect(w.end.getTime() - w.start.getTime()).toBe(30 * 86400000);
    expect(w.bucketCount).toBe(30);
  });
});

describe("formatBucketLabel / fillSeries", () => {
  it("метки часов и дней", () => {
    const w = buildDashboardWindow("day", NOW);
    expect(formatBucketLabel(new Date("2026-12-22T09:00:00Z"), 3600000)).toBe("14:00");
    expect(formatBucketLabel(w.start, 3600000)).toBe("00:00");
    expect(formatBucketLabel(new Date("2026-12-21T19:00:00Z"), 86400000)).toBe("22.12");
  });
  it("пустые корзины заполняются нулями, вне диапазона игнорируются", () => {
    const w = buildDashboardWindow("day", NOW);
    const s = fillSeries(w, [
      { idx: 14, earned: 500, redeemed: 200 },
      { idx: 30, earned: 9, redeemed: 9 },
      { idx: 3, earned: -5, redeemed: 0 },
    ]);
    expect(s).toHaveLength(24);
    expect(s[14]).toMatchObject({ label: "14:00", earned: 500, redeemed: 200 });
    expect(s[3]?.earned).toBe(0);
    expect(s[0]).toMatchObject({ earned: 0, redeemed: 0 });
  });
});

describe("getDashboardMetrics", () => {
  it("собирает карточки и ряд из результатов SQL", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ idx: 2, earned: 300, redeemed: 100 }, { idx: 5, earned: 50, redeemed: 0 }] })
      .mockResolvedValueOnce({ rows: [{ total: 4 }] })
      .mockResolvedValueOnce({ rows: [{ total: "12345" }] });
    const m = await getDashboardMetrics({ execute } as unknown as Db, { period: "day", now: NOW });
    expect(execute).toHaveBeenCalledTimes(3);
    expect(m.cards).toEqual({ earned: 350, redeemed: 100, outstandingBalance: 12345, activeCustomers: 4 });
    expect(m.series).toHaveLength(24);
    expect(m.rangeStart).toBe("2026-12-21T19:00:00.000Z");
  });
  it("пустая БД даёт нули и полный ряд", async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const m = await getDashboardMetrics({ execute } as unknown as Db, { period: "month", now: NOW });
    expect(m.cards).toEqual({ earned: 0, redeemed: 0, outstandingBalance: 0, activeCustomers: 0 });
    expect(m.series).toHaveLength(30);
  });
});
