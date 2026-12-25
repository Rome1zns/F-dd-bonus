// Чистые функции форматирования и геометрии графика дашборда (без DOM).

export interface SeriesPoint {
  bucket: string;
  label: string;
  earned: number;
  redeemed: number;
}

/** «12 500 ₸» — разделитель тысяч: обычный пробел (неразрывный внутри числа). */
export function formatKzt(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? "-" : "";
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
  return `${sign}${digits}\u00A0₸`;
}

/** Целое число с разделителями тысяч. */
export function formatInt(value: number): string {
  return formatKzt(value).replace(/\u00A0₸$/, "");
}

/** «Красивый» максимум оси Y: 1, 2, 2.5, 5 или 10 × 10^n; для нуля — 10. */
export function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 10;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  const frac = value / base;
  const step = [1, 2, 2.5, 5, 10].find((s) => frac <= s + 1e-9) ?? 10;
  return step * base;
}

export interface ChartBar {
  bucket: string;
  label: string;
  x: number;
  earnedY: number;
  earnedHeight: number;
  redeemedX: number;
  redeemedY: number;
  redeemedHeight: number;
  barWidth: number;
  labelX: number;
}

export interface ChartGeometry {
  width: number;
  height: number;
  plot: { left: number; top: number; right: number; bottom: number };
  yMax: number;
  ticks: Array<{ value: number; y: number }>;
  bars: ChartBar[];
}

const MARGIN = { left: 64, top: 12, right: 12, bottom: 32 };

export function buildChartGeometry(
  series: readonly SeriesPoint[],
  width: number,
  height: number,
): ChartGeometry {
  const plot = {
    left: MARGIN.left,
    top: MARGIN.top,
    right: Math.max(MARGIN.left + 1, width - MARGIN.right),
    bottom: Math.max(MARGIN.top + 1, height - MARGIN.bottom),
  };
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const rawMax = series.reduce((m, p) => Math.max(m, p.earned, p.redeemed), 0);
  const yMax = niceMax(rawMax);
  const scaleY = (v: number) => (Math.max(0, v) / yMax) * plotH;

  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = (yMax / 4) * i;
    return { value, y: plot.bottom - scaleY(value) };
  });

  const slot = series.length > 0 ? plotW / series.length : plotW;
  const groupW = slot * 0.72;
  const barWidth = Math.max(1, groupW / 2);

  const bars = series.map((p, i) => {
    const x = plot.left + slot * i + (slot - groupW) / 2;
    const earnedHeight = scaleY(p.earned);
    const redeemedHeight = scaleY(p.redeemed);
    return {
      bucket: p.bucket,
      label: p.label,
      x,
      earnedY: plot.bottom - earnedHeight,
      earnedHeight,
      redeemedX: x + barWidth,
      redeemedY: plot.bottom - redeemedHeight,
      redeemedHeight,
      barWidth,
      labelX: plot.left + slot * i + slot / 2,
    };
  });

  return { width, height, plot, yMax, ticks, bars };
}
