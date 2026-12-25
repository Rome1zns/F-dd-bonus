import { describe, expect, it } from "vitest";
import { buildChartGeometry, formatInt, formatKzt, niceMax } from "./dashboard-chart";

describe("formatKzt", () => {
  it("форматирует тысячи и добавляет ₸", () => {
    expect(formatKzt(12500)).toBe("12\u00A0500\u00A0₸");
    expect(formatKzt(0)).toBe("0\u00A0₸");
    expect(formatKzt(1234567)).toBe("1\u00A0234\u00A0567\u00A0₸");
  });
  it("округляет и обрабатывает отрицательные и некорректные значения", () => {
    expect(formatKzt(999.6)).toBe("1\u00A0000\u00A0₸");
    expect(formatKzt(-1500)).toBe("-1\u00A0500\u00A0₸");
    expect(formatKzt(Number.NaN)).toBe("0\u00A0₸");
  });
  it("formatInt без знака валюты", () => {
    expect(formatInt(42000)).toBe("42\u00A0000");
  });
});

describe("niceMax", () => {
  it("возвращает 10 для нуля и мусора", () => {
    expect(niceMax(0)).toBe(10);
    expect(niceMax(-5)).toBe(10);
    expect(niceMax(Number.NaN)).toBe(10);
  });
  it("округляет вверх до красивого значения", () => {
    expect(niceMax(7)).toBe(10);
    expect(niceMax(1200)).toBe(2000);
    expect(niceMax(2300)).toBe(2500);
    expect(niceMax(4100)).toBe(5000);
    expect(niceMax(10000)).toBe(10000);
  });
});

function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`нет элемента ${i}`);
  return v;
}

describe("buildChartGeometry", () => {
  const series = [
    { bucket: "a", label: "Пн", earned: 1000, redeemed: 500 },
    { bucket: "b", label: "Вт", earned: 0, redeemed: 2000 },
  ];
  const g = buildChartGeometry(series, 640, 280);

  it("строит столбики для каждой корзины внутри области графика", () => {
    expect(g.bars).toHaveLength(2);
    for (const b of g.bars) {
      expect(b.x).toBeGreaterThanOrEqual(g.plot.left);
      expect(b.redeemedX + b.barWidth).toBeLessThanOrEqual(g.plot.right);
    }
  });
  it("масштабирует высоту пропорционально максимуму", () => {
    const plotH = g.plot.bottom - g.plot.top;
    expect(g.yMax).toBe(2000);
    expect(at(g.bars, 1).redeemedHeight).toBeCloseTo(plotH);
    expect(at(g.bars, 0).earnedHeight).toBeCloseTo(plotH / 2);
    expect(at(g.bars, 1).earnedHeight).toBe(0);
    expect(at(g.bars, 0).earnedY + at(g.bars, 0).earnedHeight).toBeCloseTo(g.plot.bottom);
  });
  it("даёт 5 делений оси от 0 до yMax", () => {
    expect(g.ticks).toHaveLength(5);
    expect(at(g.ticks, 0).value).toBe(0);
    expect(at(g.ticks, 4).value).toBe(g.yMax);
    expect(at(g.ticks, 0).y).toBeCloseTo(g.plot.bottom);
  });
  it("не падает на пустом ряду", () => {
    const e = buildChartGeometry([], 640, 280);
    expect(e.bars).toEqual([]);
    expect(e.yMax).toBe(10);
  });
});
