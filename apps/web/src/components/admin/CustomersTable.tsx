"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ovx } from "@/lib/sdk";
import { AdjustBalanceDialog } from "./AdjustBalanceDialog";
import { formatKzt } from "./dashboard-chart";
import {
  adjustErrorMessage,
  adjustmentReasonLabel,
  normalizePhoneSearch,
  signedAmount,
  toSearchQuery,
  transactionReasonLabel,
  type AdjustmentReason,
} from "./customers-logic";

const LIMIT = 20;

interface CustomerItem {
  customerId: string;
  memberId: string | null;
  name: string | null;
  phone: string | null;
  balance: number;
  lifetimePoints: number;
  isFrozen: boolean;
  createdAt: Date | string;
}

interface ReceiptItem {
  orderId: string;
  receiptId: string | null;
  amount: number;
  discountAmount: number;
  status: string;
  createdAt: Date | string;
}

interface TransactionItem {
  id: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  adjustmentReason: AdjustmentReason | null;
  note: string | null;
  createdAt: Date | string;
}

interface CustomerDetail {
  customer: CustomerItem;
  receipts: ReceiptItem[];
  transactions: TransactionItem[];
}

interface CustomerList {
  items: CustomerItem[];
  total: number;
  page: number;
  limit: number;
}

const RECEIPT_STATUS: Record<string, string> = {
  CREATED: "Создан",
  PAID: "Оплачен",
  FULFILLED: "Выполнен",
  CANCELED: "Отменён",
};

function formatDate(value: Date | string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatDateTime(value: Date | string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ frozen }: { frozen: boolean }) {
  return frozen ? (
    <Badge variant="secondary">Заморожена</Badge>
  ) : (
    <Badge variant="outline" className="border-emerald-600/40 text-emerald-700">
      Активна
    </Badge>
  );
}

export function CustomersTable({ canManage }: { canManage: boolean }) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(toSearchQuery(input));
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<CustomerList>({
    queryKey: ["customer-admin-list", search ?? "", page],
    queryFn: () => ovx().customerAdmin.list({ ...(search ? { search } : {}), page, limit: LIMIT }),
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Поиск по номеру телефона"
          placeholder="Поиск по номеру телефона"
          inputMode="tel"
          className="pl-9"
          value={input}
          onChange={(e) => setInput(normalizePhoneSearch(e.target.value))}
        />
      </div>

      <div className="rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="px-4 py-3 font-medium">Телефон</th>
              <th className="px-4 py-3 font-medium">Имя</th>
              <th className="px-4 py-3 text-right font-medium">Баланс</th>
              <th className="px-4 py-3 font-medium">Статус</th>
              <th className="px-4 py-3 font-medium">Дата регистрации</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td colSpan={5} className="px-4 py-3">
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : isError ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center">
                  <p className="mb-3 text-destructive">Не удалось загрузить клиентов</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                    Повторить
                  </Button>
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                  Клиенты не найдены
                </td>
              </tr>
            ) : (
              data.items.map((c) => (
                <tr
                  key={c.customerId}
                  className="cursor-pointer border-b transition-colors last:border-0 hover:bg-muted/50"
                  tabIndex={0}
                  onClick={() => setSelectedId(c.customerId)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setSelectedId(c.customerId);
                  }}
                >
                  <td className="px-4 py-3 font-medium">{c.phone ?? "—"}</td>
                  <td className="px-4 py-3">{c.name ?? "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatKzt(c.balance)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge frozen={c.isFrozen} />
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(c.createdAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{data ? `Всего: ${data.total}` : ""}</span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1 || isFetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Назад
          </Button>
          <span>
            Страница {page} из {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages || isFetching}
            onClick={() => setPage((p) => p + 1)}
          >
            Вперёд
          </Button>
        </div>
      </div>

      <Sheet open={selectedId !== null} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent className="overflow-y-auto sm:max-w-xl">
          {selectedId ? <CustomerPanel customerId={selectedId} canManage={canManage} /> : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function CustomerPanel({ customerId, canManage }: { customerId: string; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<CustomerDetail>({
    queryKey: ["customer-admin-detail", customerId],
    queryFn: () => ovx().customerAdmin.detail({ customerId }),
  });

  const freeze = useMutation({
    mutationFn: (vars: { memberId: string; frozen: boolean }) => ovx().customerAdmin.setFrozen(vars),
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customer-admin-list"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-admin-detail", customerId] }),
      ]);
    },
    onError: (error: unknown) => setActionError(adjustErrorMessage(error)),
  });

  const customer = data?.customer;
  const memberId = customer?.memberId ?? null;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{customer?.name ?? customer?.phone ?? "Клиент"}</SheetTitle>
        <SheetDescription>{customer?.phone ?? "Сведения о клиенте"}</SheetDescription>
      </SheetHeader>

      <div className="space-y-6 px-4 pb-6">
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : isError || !data || !customer ? (
          <p className="text-destructive">Не удалось загрузить сведения о клиенте</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <p className="text-sm text-muted-foreground">Баланс</p>
                <p className="text-2xl font-semibold tabular-nums">{formatKzt(customer.balance)}</p>
              </div>
              <StatusBadge frozen={customer.isFrozen} />
            </div>

            {canManage && memberId ? (
              <div className="flex flex-wrap gap-2">
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="outline" disabled={freeze.isPending}>
                      {customer.isFrozen ? "Разморозить бонусы" : "Заморозить бонусы"}
                    </Button>
                  }
                  title={customer.isFrozen ? "Разморозить бонусы?" : "Заморозить бонусы?"}
                  description={
                    customer.isFrozen
                      ? "Клиент снова сможет списывать бонусы."
                      : "Списание бонусов у клиента будет приостановлено. Начисление кешбэка продолжится."
                  }
                  confirmLabel={customer.isFrozen ? "Разморозить" : "Заморозить"}
                  cancelLabel="Отмена"
                  pending={freeze.isPending}
                  onConfirm={async () => {
                    await freeze.mutateAsync({ memberId, frozen: !customer.isFrozen }).catch(() => undefined);
                  }}
                />
                <Button type="button" onClick={() => setAdjustOpen(true)}>
                  Корректировать баланс
                </Button>
              </div>
            ) : null}
            {actionError ? (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            ) : null}

            <section className="space-y-2">
              <h3 className="font-semibold">История чеков</h3>
              {data.receipts.length === 0 ? (
                <p className="text-sm text-muted-foreground">Чеков пока нет</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 font-medium">Чек</th>
                      <th className="py-2 text-right font-medium">Сумма</th>
                      <th className="py-2 text-right font-medium">Скидка бонусами</th>
                      <th className="py-2 pl-3 font-medium">Статус</th>
                      <th className="py-2 font-medium">Дата</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.receipts.map((r) => (
                      <tr key={r.orderId} className="border-b last:border-0">
                        <td className="py-2">{r.receiptId ?? "—"}</td>
                        <td className="py-2 text-right tabular-nums">{formatKzt(r.amount)}</td>
                        <td className="py-2 text-right tabular-nums">{formatKzt(r.discountAmount)}</td>
                        <td className="py-2 pl-3">{RECEIPT_STATUS[r.status.toUpperCase()] ?? r.status}</td>
                        <td className="py-2 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="font-semibold">История бонусных операций</h3>
              {data.transactions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Операций пока нет</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 font-medium">Тип</th>
                      <th className="py-2 text-right font-medium">Сумма</th>
                      <th className="py-2 text-right font-medium">Баланс после</th>
                      <th className="py-2 pl-3 font-medium">Дата</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.transactions.map((t) => {
                      const why = adjustmentReasonLabel(t.adjustmentReason);
                      return (
                        <tr key={t.id} className="border-b align-top last:border-0">
                          <td className="py-2">
                            {transactionReasonLabel(t.reason)}
                            {why || t.note ? (
                              <p className="text-xs text-muted-foreground">
                                {[why, t.note].filter(Boolean).join(": ")}
                              </p>
                            ) : null}
                          </td>
                          <td
                            className={
                              "py-2 text-right tabular-nums " +
                              (t.delta < 0 ? "text-destructive" : "text-emerald-700")
                            }
                          >
                            {signedAmount(t.delta)}
                          </td>
                          <td className="py-2 text-right tabular-nums">{formatKzt(t.balanceAfter)}</td>
                          <td className="py-2 pl-3 text-muted-foreground">{formatDateTime(t.createdAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            {canManage && memberId ? (
              <AdjustBalanceDialog
                open={adjustOpen}
                onOpenChange={setAdjustOpen}
                customerId={customerId}
                memberId={memberId}
                balance={customer.balance}
              />
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
