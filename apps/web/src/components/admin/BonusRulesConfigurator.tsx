"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  Bell,
  History,
  Layers,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ovx, type ApiResult } from "@/lib/sdk";
import { cn } from "@/lib/utils";

type PosBonusRulesOverviewOutput = ApiResult<
  ReturnType<typeof ovx>["pos"]["getBonusRulesOverview"]
>;

type MarginGroupCode = "A" | "B" | "C" | "D";

interface GroupDraft {
  code: MarginGroupCode;
  label: string;
  description: string | null;
  productCount: number;
  multiplier: string;
  isExclusion: boolean;
}

interface TierDraft {
  id: string;
  name: string;
  sortOrder: number;
  threshold: string;
  earnRatePercent: string;
}

interface FormState {
  dailyReportEnabled: boolean;
  ownerPhone: string;
  minEarnOrderAmountCents: string;
  bonusTtlDays: string;
  maxRedemptionPercent: string;
  minMarginPercent: string;
  budgetWarningThresholdPercent: string;
  budgetCriticalThresholdPercent: string;
  groups: GroupDraft[];
  tiers: TierDraft[];
}

interface BonusRulesConfiguratorProps {
  overview: PosBonusRulesOverviewOutput;
  onSaved: () => void;
}

const GROUP_DISPLAY_NAMES: Record<MarginGroupCode, string> = {
  A: "Группа А — Высокая маржа",
  B: "Группа Б — Средняя маржа",
  C: "Группа В — Низкая маржа",
  D: "Группа Г — Исключение",
};

function bpsToPercentString(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : String(Number(pct.toFixed(2)));
}

function parseNumberInput(value: string): number {
  const normalized = value.replace(",", ".").trim();
  if (normalized === "") return Number.NaN;
  return Number(normalized);
}

function buildInitialState(overview: PosBonusRulesOverviewOutput): FormState {
  const settings = overview.settings as PosBonusRulesOverviewOutput["settings"] & {
    dailyReportEnabled?: boolean;
    ownerPhone?: string | null;
  };

  return {
    dailyReportEnabled: settings.dailyReportEnabled ?? true,
    ownerPhone: settings.ownerPhone ?? "",
    minEarnOrderAmountCents: String(settings.minEarnOrderAmountCents),
    bonusTtlDays: String(settings.bonusTtlDays),
    maxRedemptionPercent: bpsToPercentString(settings.maxRedemptionPercentBps),
    minMarginPercent: bpsToPercentString(settings.minMarginPercentBps),
    budgetWarningThresholdPercent: bpsToPercentString(settings.budgetWarningThresholdBps),
    budgetCriticalThresholdPercent: bpsToPercentString(settings.budgetCriticalThresholdBps),
    groups: overview.groups.map((g) => ({
      code: g.code,
      label: g.label || GROUP_DISPLAY_NAMES[g.code],
      description: g.description,
      productCount: g.productCount,
      multiplier: g.isExclusion ? "0" : String(Number(g.multiplier.toFixed(2))),
      isExclusion: g.isExclusion,
    })),
    tiers: overview.tiers.map((t) => ({
      id: t.id,
      name: t.name,
      sortOrder: t.sortOrder,
      threshold: String(t.threshold),
      earnRatePercent: String(Number(t.earnRatePercent.toFixed(2))),
    })),
  };
}

function validateForm(form: FormState): string[] {
  const errors: string[] = [];

  const phone = form.ownerPhone.trim();
  if (phone !== "" && !/^\+?\d{10,15}$/.test(phone.replace(/[\s()-]/g, ""))) {
    errors.push("Телефон WhatsApp владельца должен быть в формате +77012345678.");
  }

  const minEarn = parseNumberInput(form.minEarnOrderAmountCents);
  if (!Number.isFinite(minEarn) || minEarn < 0 || minEarn > 1_000_000 || !Number.isInteger(minEarn)) {
    errors.push("Мин. сумма чека должна быть целым числом от 0 до 1 000 000 ₸.");
  }

  const ttl = parseNumberInput(form.bonusTtlDays);
  if (!Number.isFinite(ttl) || ttl < 1 || ttl > 3650 || !Number.isInteger(ttl)) {
    errors.push("Срок жизни FIFO-партии должен быть целым числом от 1 до 3650 дней.");
  }

  const maxRedeem = parseNumberInput(form.maxRedemptionPercent);
  if (!Number.isFinite(maxRedeem) || maxRedeem < 0 || maxRedeem > 100) {
    errors.push("Лимит списания бонусов должен быть в диапазоне от 0% до 100%.");
  }

  const minMargin = parseNumberInput(form.minMarginPercent);
  if (!Number.isFinite(minMargin) || minMargin < 0 || minMargin > 99) {
    errors.push("Минимальная валовая маржа должна быть в диапазоне от 0% до 99%.");
  }

  const warningPct = parseNumberInput(form.budgetWarningThresholdPercent);
  if (!Number.isFinite(warningPct) || warningPct < 0 || warningPct > 100) {
    errors.push("Порог предупреждения бюджета должен быть в диапазоне от 0% до 100%.");
  }

  const criticalPct = parseNumberInput(form.budgetCriticalThresholdPercent);
  if (!Number.isFinite(criticalPct) || criticalPct < 0 || criticalPct > 100) {
    errors.push("Критический порог бюджета должен быть в диапазоне от 0% до 100%.");
  }

  if (Number.isFinite(warningPct) && Number.isFinite(criticalPct) && criticalPct < warningPct) {
    errors.push("Критический порог бюджета должен быть больше или равен порогу предупреждения.");
  }

  for (const group of form.groups) {
    if (!group.isExclusion) {
      const m = parseNumberInput(group.multiplier);
      if (!Number.isFinite(m) || m < 0 || m > 2) {
        errors.push(`Множитель для «${group.label}» должен быть числом от 0.0 до 2.0.`);
      }
    }
  }

  for (const tier of form.tiers) {
    const threshold = parseNumberInput(tier.threshold);
    if (!Number.isFinite(threshold) || threshold < 0 || !Number.isInteger(threshold)) {
      errors.push(`Порог уровня «${tier.name}» должен быть целым числом ≥ 0 ₸.`);
    }
    const rate = parseNumberInput(tier.earnRatePercent);
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
      errors.push(`Ставка кешбэка уровня «${tier.name}» должна быть в диапазоне от 0% до 50%.`);
    }
  }

  return errors;
}

export function BonusRulesConfigurator({ overview, onSaved }: BonusRulesConfiguratorProps) {
  const queryClient = useQueryClient();
  const initialSnapshot = useMemo(() => buildInitialState(overview), [overview]);
  const [form, setForm] = useState<FormState>(initialSnapshot);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [prevOverview, setPrevOverview] = useState(overview);
  if (overview !== prevOverview) {
    setPrevOverview(overview);
    setForm(initialSnapshot);
    setValidationErrors([]);
  }

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialSnapshot),
    [form, initialSnapshot],
  );

  const mutation = useMutation({
    mutationFn: async (current: FormState) => {
      const payload = {
        dailyReportEnabled: current.dailyReportEnabled,
        ownerPhone: current.ownerPhone.trim() === "" ? null : current.ownerPhone.trim(),
        minEarnOrderAmountCents: Math.round(parseNumberInput(current.minEarnOrderAmountCents)),
        bonusTtlDays: Math.round(parseNumberInput(current.bonusTtlDays)),
        maxRedemptionPercentBps: Math.round(parseNumberInput(current.maxRedemptionPercent) * 100),
        minMarginPercentBps: Math.round(parseNumberInput(current.minMarginPercent) * 100),
        budgetWarningThresholdBps: Math.round(
          parseNumberInput(current.budgetWarningThresholdPercent) * 100,
        ),
        budgetCriticalThresholdBps: Math.round(
          parseNumberInput(current.budgetCriticalThresholdPercent) * 100,
        ),
        groups: current.groups.map((g) => {
          const multiplier = g.isExclusion ? 0 : parseNumberInput(g.multiplier);
          return {
            code: g.code,
            multiplierBps: Math.round(multiplier * 10000),
            isExclusion: g.isExclusion,
          };
        }),
        tiers: current.tiers.map((t) => ({
          id: t.id,
          threshold: Math.round(parseNumberInput(t.threshold)),
          earnRateBps: Math.round(parseNumberInput(t.earnRatePercent) * 100),
        })),
      };

      return ovx().pos.updateBonusRulesConfig(payload);
    },
    onSuccess: () => {
      toast.success("Параметры программы лояльности сохранены");
      void queryClient.invalidateQueries({ queryKey: ["pos", "bonus-rules"] });
      void queryClient.invalidateQueries({ queryKey: ["pos-bonus-rules-overview"] });
      onSaved();
    },
    onError: (error) => {
      const message =
        error instanceof Error ? error.message : "Не удалось сохранить конфигурацию";
      toast.error(message);
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errors = validateForm(form);
    if (errors.length > 0) {
      setValidationErrors(errors);
      toast.error("Проверьте корректность введённых параметров");
      return;
    }
    setValidationErrors([]);
    mutation.mutate(form);
  }

  function handleReset() {
    setForm(initialSnapshot);
    setValidationErrors([]);
  }

  function updateGroup(code: MarginGroupCode, patch: Partial<GroupDraft>) {
    setForm((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (g.code === code ? { ...g, ...patch } : g)),
    }));
  }

  function updateTier(id: string, patch: Partial<TierDraft>) {
    setForm((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Шапка конфигуратора */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Конфигуратор параметров без разработчика
          </h2>
          <p className="text-xs text-muted-foreground">
            Все изменения применяются сразу после сохранения и фиксируются в журнале аудита.
          </p>
        </div>
        <Link
          href="/settings/audit-log"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "border-emerald-200 bg-background text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300",
          )}
        >
          <History className="h-3.5 w-3.5" />
          Журнал изменений конфигурации
        </Link>
      </div>

      {/* Ошибки валидации */}
      {validationErrors.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50/80 p-4 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            Исправьте ошибки перед сохранением:
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            {validationErrors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Секция 1: Уведомления владельцу */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">Уведомления владельцу</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Автоматическая сводка показателей программы лояльности и предупреждения о бюджете в WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 p-3.5">
            <div className="space-y-0.5">
              <Label htmlFor="cfg-daily-report" className="text-sm font-medium text-foreground">
                Вечерний отчёт в 19:00
              </Label>
              <p className="text-xs text-muted-foreground">
                Ежедневная сводка по чекам, начислениям и списаниям.
              </p>
            </div>
            <Switch
              id="cfg-daily-report"
              checked={form.dailyReportEnabled}
              onCheckedChange={(checked) =>
                setForm((prev) => ({ ...prev, dailyReportEnabled: checked }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-owner-phone" className="text-xs font-medium">
              Телефон WhatsApp владельца
            </Label>
            <Input
              id="cfg-owner-phone"
              type="tel"
              placeholder="+77012345678"
              value={form.ownerPhone}
              onChange={(e) => setForm((prev) => ({ ...prev, ownerPhone: e.target.value }))}
            />
            <p className="text-[11px] text-muted-foreground">
              Оставьте пустым, чтобы временно отключить адресную доставку в WhatsApp.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Секция 2: Лимиты и экономика */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">Лимиты и экономика</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Ограничения начисления, списания и контроля бонусного бюджета. Проценты автоматически конвертируются в базисные пункты (bps).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="cfg-min-earn" className="text-xs">
              Мин. сумма чека для начисления (₸)
            </Label>
            <Input
              id="cfg-min-earn"
              type="number"
              min={0}
              max={1000000}
              step={100}
              value={form.minEarnOrderAmountCents}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, minEarnOrderAmountCents: e.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-ttl" className="text-xs">
              Срок жизни FIFO-партии (дней)
            </Label>
            <Input
              id="cfg-ttl"
              type="number"
              min={1}
              max={3650}
              step={1}
              value={form.bonusTtlDays}
              onChange={(e) => setForm((prev) => ({ ...prev, bonusTtlDays: e.target.value }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-max-redeem" className="text-xs">
              Лимит списания бонусов (%)
            </Label>
            <Input
              id="cfg-max-redeem"
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={form.maxRedemptionPercent}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, maxRedemptionPercent: e.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-min-margin" className="text-xs">
              Мин. валовая маржа (%)
            </Label>
            <Input
              id="cfg-min-margin"
              type="number"
              min={0}
              max={99}
              step={0.5}
              value={form.minMarginPercent}
              onChange={(e) => setForm((prev) => ({ ...prev, minMarginPercent: e.target.value }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-budget-warning" className="text-xs">
              Порог предупреждения бюджета (%)
            </Label>
            <Input
              id="cfg-budget-warning"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={form.budgetWarningThresholdPercent}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, budgetWarningThresholdPercent: e.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cfg-budget-critical" className="text-xs">
              Критический порог бюджета (%)
            </Label>
            <Input
              id="cfg-budget-critical"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={form.budgetCriticalThresholdPercent}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, budgetCriticalThresholdPercent: e.target.value }))
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Секция 3: Маржинальные группы А/Б/В/Г */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">
              Маржинальные группы товаров (А / Б / В / Г)
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Множитель определяет долю кешбэка от ставки уровня клиента (например, 1.0, 0.7, 0.4, 0.0).
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Код</TableHead>
                  <TableHead>Группа</TableHead>
                  <TableHead className="w-40">Множитель</TableHead>
                  <TableHead className="w-56">Исключение (0 бонусов)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {form.groups.map((group) => (
                  <TableRow key={group.code}>
                    <TableCell className="font-mono font-semibold">{group.code}</TableCell>
                    <TableCell>
                      <div className="font-medium text-foreground">{group.label}</div>
                      <div className="text-xs text-muted-foreground">
                        Товаров в группе: {group.productCount.toLocaleString("ru-RU")}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Input
                        aria-label={`Множитель группы ${group.code}`}
                        type="number"
                        min={0}
                        max={2}
                        step={0.1}
                        disabled={group.isExclusion}
                        value={group.isExclusion ? "0" : group.multiplier}
                        onChange={(e) =>
                          updateGroup(group.code, { multiplier: e.target.value })
                        }
                        className="w-28 font-mono"
                      />
                    </TableCell>
                    <TableCell>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                        <Checkbox
                          checked={group.isExclusion}
                          onCheckedChange={(checked) => {
                            const excluded = checked === true;
                            updateGroup(group.code, {
                              isExclusion: excluded,
                              multiplier: excluded ? "0" : group.multiplier === "0" ? "1" : group.multiplier,
                            });
                          }}
                        />
                        <span>Исключение (0 бонусов)</span>
                      </label>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Секция 4: Уровни клиентов */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-emerald-600" />
            <CardTitle className="text-base font-semibold">
              Уровни клиентов (loyalty_tier)
            </CardTitle>
          </div>
          <CardDescription className="text-xs">
            Порог за скользящие 12 месяцев (₸) и базовая ставка кешбэка (%) для каждого уровня программы.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            {form.tiers.map((tier) => (
              <div
                key={tier.id}
                className="space-y-3 rounded-lg border border-border/70 bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{tier.name}</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-200 bg-emerald-50 font-mono text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                  >
                    {tier.earnRatePercent || "0"}%
                  </Badge>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`cfg-tier-threshold-${tier.id}`} className="text-xs">
                    Порог (₸ за 12 мес.)
                  </Label>
                  <Input
                    id={`cfg-tier-threshold-${tier.id}`}
                    type="number"
                    min={0}
                    step={500}
                    value={tier.threshold}
                    onChange={(e) => updateTier(tier.id, { threshold: e.target.value })}
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`cfg-tier-rate-${tier.id}`} className="text-xs">
                    Кешбэк (%)
                  </Label>
                  <Input
                    id={`cfg-tier-rate-${tier.id}`}
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={tier.earnRatePercent}
                    onChange={(e) => updateTier(tier.id, { earnRatePercent: e.target.value })}
                    className="font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Панель сохранения */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-4">
        <div className="text-xs text-muted-foreground">
          {isDirty
            ? "Есть несохранённые изменения в параметрах программы."
            : "Все параметры соответствуют сохранённой конфигурации."}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!isDirty || mutation.isPending}
            onClick={handleReset}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Сбросить
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={!isDirty || mutation.isPending}
            className="bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
          >
            {mutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Сохранить конфигурацию
          </Button>
        </div>
      </div>
    </form>
  );
}
