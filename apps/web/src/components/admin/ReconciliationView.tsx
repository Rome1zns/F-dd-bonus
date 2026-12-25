"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  Scale,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ovx } from "@/lib/sdk";
import { downloadReconciliationExcel } from "./reconciliation-export";

function formatTenge(value: number): string {
  return `${Math.round(value).toLocaleString("ru-RU")} ₸`;
}

function formatDateTimeRu(value: Date | string | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status, discrepancy }: { status: string; discrepancy: number }) {
  const isMatched = status === "MATCHED" || (status !== "DISCREPANCY" && discrepancy === 0);

  if (isMatched) {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
      >
        <CheckCircle2 className="h-3 w-3" />
        Совпадает
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="gap-1 border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
    >
      <AlertTriangle className="h-3 w-3" />
      Расхождение
    </Badge>
  );
}

export function ReconciliationView() {
  const [shiftInput, setShiftInput] = useState("");
  const parsedShift = (() => {
    const trimmed = shiftInput.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    return Number.isInteger(num) && num > 0 ? num : undefined;
  })();

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["pos-reconciliations", parsedShift],
    queryFn: () =>
      ovx().pos.listReconciliations({
        limit: 100,
        shiftNumber: parsedShift,
      }),
  });

  const rows = data?.items ?? [];

  const totalSales = rows.reduce((sum, r) => sum + r.totalSalesCents, 0);
  const totalDiscount = rows.reduce((sum, r) => sum + r.totalDiscountPointsCents, 0);
  const totalEarned = rows.reduce((sum, r) => sum + r.totalEarnedPointsCents, 0);
  const discrepancyCount = rows.filter(
    (r) => r.status === "DISCREPANCY" || r.discountDiscrepancyCents !== 0,
  ).length;

  const handleExport = () => {
    if (rows.length === 0) return;
    downloadReconciliationExcel(rows);
  };

  return (
    <div className="space-y-6">
      {/* Заголовок */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Сверка с 1С
            </h1>
            <p className="text-sm text-muted-foreground">
              Z-отчёты закрытых кассовых смен, контроль расхождений бонусных скидок с 1С и экспорт в Excel
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Обновить
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleExport}
            disabled={rows.length === 0}
            className="gap-1.5"
          >
            <Download className="h-4 w-4" />
            Экспорт в Excel
          </Button>
        </div>
      </header>

      {/* Сводные карточки */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/60 shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Выручка за период</CardDescription>
            <CardTitle className="text-xl font-semibold font-mono">
              {isLoading ? <Skeleton className="h-6 w-28" /> : formatTenge(totalSales)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-border/60 shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Скидка бонусами (Bonus24)</CardDescription>
            <CardTitle className="text-xl font-semibold font-mono">
              {isLoading ? <Skeleton className="h-6 w-24" /> : formatTenge(totalDiscount)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-border/60 shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Начислено бонусов</CardDescription>
            <CardTitle className="text-xl font-semibold font-mono text-emerald-700 dark:text-emerald-400">
              {isLoading ? <Skeleton className="h-6 w-24" /> : formatTenge(totalEarned)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="border-border/60 shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Смен с расхождением</CardDescription>
            <CardTitle
              className={`text-xl font-semibold font-mono ${
                discrepancyCount > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {isLoading ? <Skeleton className="h-6 w-12" /> : discrepancyCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Фильтр и таблица */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <CardTitle className="text-base font-semibold">Журнал смен</CardTitle>
            <CardDescription className="text-xs">
              Показано смен: {rows.length} (максимум 100 последних)
            </CardDescription>
          </div>
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              inputMode="numeric"
              placeholder="Фильтр по № смены (например, 12)"
              value={shiftInput}
              onChange={(e) => setShiftInput(e.target.value.replace(/[^\d]/g, ""))}
              className="pl-9"
              aria-label="Поиск по номеру смены"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-6">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : isError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <AlertTriangle className="h-6 w-6 text-red-600" />
              <p className="text-sm text-muted-foreground">
                Не удалось загрузить данные сверки с 1С.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                Повторить
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <div className="rounded-full bg-emerald-50 p-3 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                <Scale className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-foreground">
                {parsedShift
                  ? `Смена № ${parsedShift} не найдена`
                  : "Закрытых смен пока нет"}
              </p>
              <p className="max-w-md text-xs text-muted-foreground">
                {parsedShift
                  ? "Очистите фильтр по номеру смены, чтобы увидеть все доступные Z-отчёты."
                  : "После закрытия первой смены в 1С (Z-отчёт) здесь появятся итоги выручки, бонусных скидок и результат сверки."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">№ смены</TableHead>
                    <TableHead className="whitespace-nowrap">Открыта / Закрыта</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Чеков</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Выручка (₸)</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Скидка бонусами (₸)</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Начислено (₸)</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Скидка 1С (₸)</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Расхождение (₸)</TableHead>
                    <TableHead className="whitespace-nowrap">Статус</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono font-semibold">
                        #{row.shiftNumber}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        <div>{formatDateTimeRu(row.openedAt)}</div>
                        <div>{formatDateTimeRu(row.closedAt)}</div>
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {row.receiptsCount.toLocaleString("ru-RU")}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        {formatTenge(row.totalSalesCents)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatTenge(row.totalDiscountPointsCents)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-emerald-700 dark:text-emerald-400">
                        {formatTenge(row.totalEarnedPointsCents)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {formatTenge(row.oneCDiscountCents)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-medium ${
                          row.discountDiscrepancyCents !== 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-muted-foreground"
                        }`}
                      >
                        {formatTenge(row.discountDiscrepancyCents)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={row.status}
                          discrepancy={row.discountDiscrepancyCents}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
