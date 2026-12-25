"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  Calculator,
  Clock,
  Layers,
  ShieldAlert,
  SlidersHorizontal,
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ovx } from "@/lib/sdk";
import { BonusRulesConfigurator } from "./BonusRulesConfigurator";

type MarginGroupCode = "A" | "B" | "C" | "D";

const GROUP_DISPLAY_NAMES: Record<MarginGroupCode, string> = {
  A: "Группа А — Высокая маржа",
  B: "Группа Б — Средняя маржа",
  C: "Группа В — Низкая маржа",
  D: "Группа Г — Исключение",
};

const FALLBACK_TIERS = [
  { id: "guest", name: "Гость", threshold: 0, earnRateBps: 200, earnRatePercent: 2, sortOrder: 1 },
  { id: "regular", name: "Постоянный клиент", threshold: 5000, earnRateBps: 300, earnRatePercent: 3, sortOrder: 2 },
  { id: "friend", name: "Друг Доктора", threshold: 15000, earnRateBps: 500, earnRatePercent: 5, sortOrder: 3 },
];

function formatTenge(value: number): string {
  return `${Math.round(value).toLocaleString("ru-RU")} ₸`;
}

function formatPercent(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

export function BonusRulesView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["pos-bonus-rules-overview"],
    queryFn: () => ovx().pos.getBonusRulesOverview(),
  });

  // Состояние интерактивного калькулятора чека
  const [amountInput, setAmountInput] = useState("25000");
  const [groupCode, setGroupCode] = useState<MarginGroupCode>("A");
  const [tierId, setTierId] = useState<string>("");
  const [requestedDiscountInput, setRequestedDiscountInput] = useState("0");
  const [costInput, setCostInput] = useState("");

  const groups = data?.groups ?? [];
  const tiers = data?.tiers && data.tiers.length > 0 ? data.tiers : FALLBACK_TIERS;
  const settings = data?.settings ?? {
    minEarnOrderAmountCents: 3000,
    maxRedemptionPercentBps: 1500,
    bonusTtlDays: 180,
    minMarginPercentBps: 1000,
    budgetWarningThresholdBps: 250,
    budgetCriticalThresholdBps: 300,
  };

  const activeTierId = tierId || tiers[0]?.id || "";
  const activeTier = tiers.find((t) => t.id === activeTierId) ?? tiers[0];

  const calc = useMemo(() => {
    const orderAmount = Math.max(0, Number(amountInput) || 0);
    const requestedDiscount = Math.max(0, Number(requestedDiscountInput) || 0);
    const costValue = costInput.trim() === "" ? null : Math.max(0, Number(costInput) || 0);

    const groupObj = groups.find((g) => g.code === groupCode);
    const multiplier = groupObj
      ? groupObj.multiplier
      : groupCode === "A"
        ? 1.0
        : groupCode === "B"
          ? 0.7
          : groupCode === "C"
            ? 0.4
            : 0.0;
    const isExcluded = groupObj ? groupObj.isExclusion : groupCode === "D";

    const maxByPercent = Math.floor((orderAmount * settings.maxRedemptionPercentBps) / 10000);

    // Защита минимальной маржи: (выручка - себестоимость) / выручка >= minMarginPercentBps / 10000
    // => выручка >= себестоимость / (1 - minMargin)
    // => maxDiscount = orderAmount - minAllowedRevenue
    const minMarginRatio = settings.minMarginPercentBps / 10000;
    const maxByMargin =
      costValue !== null && minMarginRatio < 1
        ? Math.max(0, Math.floor(orderAmount - costValue / (1 - minMarginRatio)))
        : null;

    const effectiveCap = maxByMargin !== null ? Math.min(maxByPercent, maxByMargin) : maxByPercent;
    const appliedDiscount = Math.min(requestedDiscount, effectiveCap);
    const payableAmount = Math.max(0, orderAmount - appliedDiscount);

    const belowMinThreshold = orderAmount < settings.minEarnOrderAmountCents;
    const usedBonuses = appliedDiscount > 0;
    const baseRate = (activeTier?.earnRateBps ?? 200) / 10000;

    let earnBlockReason: string | null = null;
    if (usedBonuses) {
      earnBlockReason = "Списаны бонусы — начисление 0 ₸";
    } else if (isExcluded) {
      earnBlockReason = "Группа Г (Исключение) — начисление 0 ₸";
    } else if (belowMinThreshold) {
      earnBlockReason = `Сумма чека ниже порога ${formatTenge(settings.minEarnOrderAmountCents)}`;
    }

    const projectedCashback = earnBlockReason
      ? 0
      : Math.floor(payableAmount * baseRate * multiplier);

    return {
      orderAmount,
      multiplier,
      isExcluded,
      maxByPercent,
      maxByMargin,
      appliedDiscount,
      payableAmount,
      projectedCashback,
      earnBlockReason,
      earnRatePercent: activeTier?.earnRatePercent ?? 2,
    };
  }, [amountInput, requestedDiscountInput, costInput, groupCode, groups, activeTier, settings]);

  if (isError) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Правила бонусов</h1>
        </header>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12">
            <AlertTriangle className="h-6 w-6 text-red-600" />
            <p className="text-sm text-muted-foreground">
              Не удалось загрузить конфигурацию правил бонусной программы.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              Повторить
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Заголовок */}
      <header className="flex items-center gap-3">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400">
          <SlidersHorizontal className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Правила бонусов
          </h1>
          <p className="text-sm text-muted-foreground">
            Маржинальные группы товаров, уровни клиентов «Домашний доктор», параметры FIFO-сгорания и калькулятор чека
          </p>
        </div>
      </header>

      <Tabs defaultValue="overview" className="space-y-6">
        <TabsList>
          <TabsTrigger value="overview">Обзор и калькулятор</TabsTrigger>
          <TabsTrigger value="configurator">Конфигуратор параметров</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">

      {/* Блок 1: Маржинальные группы А/Б/В/Г */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-600" />
              <CardTitle className="text-base font-semibold">
                Маржинальные группы товаров (А / Б / В / Г)
              </CardTitle>
            </div>
            <Badge
              variant="outline"
              className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
            >
              Порог минимального чека: {isLoading ? "…" : formatTenge(settings.minEarnOrderAmountCents)}
            </Badge>
          </div>
          <CardDescription className="text-xs">
            Итоговый кешбэк = ставка уровня клиента × множитель маржинальной группы товара.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-6">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Код</TableHead>
                    <TableHead>Группа</TableHead>
                    <TableHead className="text-right">Множитель</TableHead>
                    <TableHead className="text-right">Товаров</TableHead>
                    <TableHead>Особенность</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((group) => (
                    <TableRow key={group.code}>
                      <TableCell className="font-mono font-semibold">{group.code}</TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {group.label || GROUP_DISPLAY_NAMES[group.code]}
                        </div>
                        {group.description ? (
                          <div className="text-xs text-muted-foreground">{group.description}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold">
                        ×{group.multiplier.toFixed(1)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {group.productCount.toLocaleString("ru-RU")}
                      </TableCell>
                      <TableCell>
                        {group.isExclusion ? (
                          <Badge
                            variant="outline"
                            className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
                          >
                            Исключение
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">Участвует в кешбэке</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Блок 2: Уровни клиентов */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">
              Уровни клиентов (loyalty_tier)
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Порог рассчитывается по сумме начисленных бонусов за скользящие 12 месяцев. Автоповышение происходит сразу на чеке, автопонижение — на 1 уровень ежедневно при снижении показателя ниже порога.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-28 w-full" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {tiers.map((tier) => (
                <div
                  key={tier.id}
                  className="rounded-lg border border-border/70 bg-card p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{tier.name}</span>
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 font-mono text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                    >
                      {tier.earnRatePercent}%
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Порог за скользящие 12 мес.:{" "}
                    <span className="font-mono font-medium text-foreground">
                      {tier.threshold > 0 ? formatTenge(tier.threshold) : "0 ₸ (базовый)"}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-relaxed">
                    Автоповышение на чеке • Автопонижение на 1 уровень ежедневно
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Блок 3: FIFO-сгорание и экономический контроль */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">
              FIFO-сгорание и экономический контроль
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Текущие лимиты рабочего пространства из базы данных, защищающие маржинальность сети.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5 space-y-1">
              <div className="text-xs text-muted-foreground">Срок жизни партии (FIFO)</div>
              <div className="text-xl font-semibold font-mono text-foreground">
                {isLoading ? <Skeleton className="h-6 w-20" /> : `${settings.bonusTtlDays} дн.`}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5 space-y-1">
              <div className="text-xs text-muted-foreground">Лимит списания от чека</div>
              <div className="text-xl font-semibold font-mono text-foreground">
                {isLoading ? (
                  <Skeleton className="h-6 w-16" />
                ) : (
                  formatPercent(settings.maxRedemptionPercentBps)
                )}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5 space-y-1">
              <div className="text-xs text-muted-foreground">Минимальная маржа</div>
              <div className="text-xl font-semibold font-mono text-foreground">
                {isLoading ? (
                  <Skeleton className="h-6 w-16" />
                ) : (
                  formatPercent(settings.minMarginPercentBps)
                )}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5 space-y-1">
              <div className="text-xs text-muted-foreground">Пороги бонусного бюджета</div>
              <div className="text-sm font-semibold font-mono text-foreground leading-snug pt-0.5">
                {isLoading ? (
                  <Skeleton className="h-6 w-28" />
                ) : (
                  <>
                    <span className="text-amber-700 dark:text-amber-400">
                      {formatPercent(settings.budgetWarningThresholdBps)} пред.
                    </span>
                    {" / "}
                    <span className="text-red-600 dark:text-red-400">
                      {formatPercent(settings.budgetCriticalThresholdBps)} крит.
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-3 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/20 dark:text-emerald-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div>
                <strong>0 начислений при оплате бонусами:</strong> если покупатель списывает хотя бы 1 ₸ бонусами в чеке, новый кешбэк за этот чек не начисляется.
              </div>
            </div>
            <div className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs text-foreground">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <strong>Невозврат списанных бонусов:</strong> при возврате товара списанные ранее бонусы не возвращаются на баланс, а начисленный кешбэк сторнируется.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Блок 4: Интерактивный калькулятор чека */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">
              Интерактивный калькулятор чека
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Мгновенный расчёт максимальной скидки, защиты маржи и прогноза кешбэка на стороне браузера (без обращений к БД).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Ввод параметров */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="calc-amount" className="text-xs">
                  Сумма чека (₸)
                </Label>
                <Input
                  id="calc-amount"
                  type="number"
                  min={0}
                  step={100}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="calc-discount" className="text-xs">
                  Запрашиваемая скидка (₸)
                </Label>
                <Input
                  id="calc-discount"
                  type="number"
                  min={0}
                  step={100}
                  value={requestedDiscountInput}
                  onChange={(e) => setRequestedDiscountInput(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Маржинальная группа</Label>
                <Select
                  value={groupCode}
                  onValueChange={(v) => setGroupCode(v as MarginGroupCode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A">А — Высокая маржа (×1.0)</SelectItem>
                    <SelectItem value="B">Б — Средняя маржа (×0.7)</SelectItem>
                    <SelectItem value="C">В — Низкая маржа (×0.4)</SelectItem>
                    <SelectItem value="D">Г — Исключение (×0.0)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Уровень клиента</Label>
                <Select value={activeTierId} onValueChange={(v) => setTierId(v ?? "")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tiers.map((tier) => (
                      <SelectItem key={tier.id} value={tier.id}>
                        {tier.name} ({tier.earnRatePercent}%)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="calc-cost" className="text-xs">
                  Себестоимость чека (₸, опционально — для проверки защиты маржи {formatPercent(settings.minMarginPercentBps)})
                </Label>
                <Input
                  id="calc-cost"
                  type="number"
                  min={0}
                  step={100}
                  placeholder="Например, 18000"
                  value={costInput}
                  onChange={(e) => setCostInput(e.target.value)}
                />
              </div>
            </div>

            {/* Итог расчёта */}
            <div className="rounded-lg border border-border/70 bg-muted/20 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs border-b border-border/50 pb-2">
                <span className="text-muted-foreground">
                  Лимит по проценту ({formatPercent(settings.maxRedemptionPercentBps)}):
                </span>
                <span className="font-mono font-medium">{formatTenge(calc.maxByPercent)}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-b border-border/50 pb-2">
                <span className="text-muted-foreground">
                  Лимит по защите маржи ({formatPercent(settings.minMarginPercentBps)}):
                </span>
                <span className="font-mono font-medium">
                  {calc.maxByMargin !== null ? formatTenge(calc.maxByMargin) : "Не указана себестоимость"}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm border-b border-border/50 pb-2">
                <span className="text-foreground font-medium">Итоговая применяемая скидка:</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatTenge(calc.appliedDiscount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm border-b border-border/50 pb-2">
                <span className="text-foreground font-medium">К оплате деньгами:</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatTenge(calc.payableAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div>
                  <div className="text-sm font-medium text-foreground">Прогноз кешбэка</div>
                  <div className="text-[11px] text-muted-foreground">
                    {calc.earnBlockReason
                      ? calc.earnBlockReason
                      : `Ставка ${calc.earnRatePercent}% × множитель ${calc.multiplier.toFixed(1)}`}
                  </div>
                </div>
                <span
                  className={`font-mono text-xl font-bold ${
                    calc.projectedCashback > 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-muted-foreground"
                  }`}
                >
                  {formatTenge(calc.projectedCashback)}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="configurator" className="space-y-6">
          {isLoading || !data ? (
            <Card className="border-border/60 shadow-xs">
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-10 w-64" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-40 w-full" />
              </CardContent>
            </Card>
          ) : (
            <BonusRulesConfigurator overview={data} onSaved={() => void refetch()} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
