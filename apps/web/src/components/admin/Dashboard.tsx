"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { type ApiResult, type OfferKitClient, ovx } from "@/lib/sdk";
import { buildChartGeometry, formatInt, formatKzt } from "./dashboard-chart";

type Period = "day" | "week" | "month";
type Metrics = ApiResult<OfferKitClient["dashboard"]["metrics"]>;

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: "day", label: "День" },
  { value: "week", label: "Неделя" },
  { value: "month", label: "Месяц" },
];

const EARNED_COLOR = "oklch(0.508 0.118 165.6)";
const REDEEMED_COLOR = "oklch(0.7 0.15 70)";

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

export function Dashboard() {
  const [period, setPeriod] = useState<Period>("week");
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["dashboard-metrics", period],
    queryFn: () => ovx().dashboard.metrics({ period }),
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Дашборд</h1>
        <div role="group" aria-label="Период" className="inline-flex gap-1 rounded-lg border bg-card p-1">
          {PERIODS.map((p) => (
            <Button
              key={p.value}
              type="button"
              size="sm"
              variant={period === p.value ? "default" : "ghost"}
              aria-pressed={period === p.value}
              onClick={() => setPeriod(p.value)}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </header>

      {isLoading ? (
        <LoadingState />
      ) : isError || !data ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10">
            <p role="alert" className="text-sm text-muted-foreground">
              Не удалось загрузить данные
            </p>
            <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
              Повторить
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Content data={data} />
      )}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Загрузка">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

function Content({ data }: { data: Metrics }) {
  const { cards } = data;
  const items = [
    { label: "Начислено бонусов", value: formatKzt(cards.earned) },
    { label: "Списано бонусов", value: formatKzt(cards.redeemed) },
    { label: "Баланс на руках", value: formatKzt(cards.outstandingBalance) },
    { label: "Активные клиенты", value: formatInt(cards.activeCustomers) },
  ];
  const hasOps = data.series.some((p) => p.earned > 0 || p.redeemed > 0);

  return (
    <>
      <section aria-label="Ключевые показатели" className="space-y-2">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((c) => (
            <Card key={c.label}>
              <CardHeader>
                <CardTitle className="text-sm font-medium text-muted-foreground">{c.label}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{c.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          Период: {formatDate(data.rangeStart)} — {formatDate(data.rangeEnd)}
        </p>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Динамика бонусов</CardTitle>
        </CardHeader>
        <CardContent>
          {hasOps ? (
            <Chart series={data.series} />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">
              За выбранный период операций нет
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Chart({ series }: { series: Metrics["series"] }) {
  const W = 720;
  const H = 300;
  const g = buildChartGeometry(series, W, H);
  // Подписи оси X прореживаем, чтобы не наезжали друг на друга.
  const every = Math.max(1, Math.ceil(series.length / 12));

  return (
    <div className="space-y-3">
      <div className="flex gap-4 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: EARNED_COLOR }} aria-hidden="true" />
          Начислено
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: REDEEMED_COLOR }} aria-hidden="true" />
          Списано
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="График начисленных и списанных бонусов по периодам; данные приведены в таблице ниже"
      >
        {g.ticks.map((t) => (
          <g key={t.value}>
            <line x1={g.plot.left} x2={g.plot.right} y1={t.y} y2={t.y} stroke="currentColor" strokeOpacity={0.12} />
            <text x={g.plot.left - 8} y={t.y + 4} textAnchor="end" fontSize={11} fill="currentColor" fillOpacity={0.65}>
              {formatInt(t.value)}
            </text>
          </g>
        ))}
        {g.bars.map((b, i) => (
          <g key={b.bucket}>
            <title>{`${b.label}: начислено ${formatKzt(series[i]?.earned ?? 0)}, списано ${formatKzt(series[i]?.redeemed ?? 0)}`}</title>
            <rect x={b.x} y={b.earnedY} width={b.barWidth} height={b.earnedHeight} fill={EARNED_COLOR} />
            <rect x={b.redeemedX} y={b.redeemedY} width={b.barWidth} height={b.redeemedHeight} fill={REDEEMED_COLOR} />
            {i % every === 0 && (
              <text x={b.labelX} y={g.plot.bottom + 18} textAnchor="middle" fontSize={11} fill="currentColor" fillOpacity={0.65}>
                {b.label}
              </text>
            )}
          </g>
        ))}
        <line x1={g.plot.left} x2={g.plot.right} y1={g.plot.bottom} y2={g.plot.bottom} stroke="currentColor" strokeOpacity={0.3} />
      </svg>
      <table className="sr-only">
        <caption>Начислено и списано бонусов по периодам</caption>
        <thead>
          <tr>
            <th scope="col">Период</th>
            <th scope="col">Начислено</th>
            <th scope="col">Списано</th>
          </tr>
        </thead>
        <tbody>
          {series.map((p) => (
            <tr key={p.bucket}>
              <th scope="row">{p.label}</th>
              <td>{formatKzt(p.earned)}</td>
              <td>{formatKzt(p.redeemed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
