"use client";

import Link from "next/link";
import { useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { DataTable } from "@/components/dashboard/data-table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCursorPagination } from "@/hooks/use-cursor-pagination";
import { Money } from "@/components/dashboard/money";
import { type ApiListItem, type OfferKitClient, ovx } from "@/lib/sdk";

type OrderRow = ApiListItem<OfferKitClient["orders"]["list"]>;

type Status = "" | "CREATED" | "PAID" | "CANCELED" | "FULFILLED";

const STATUS_BADGE: Record<Exclude<Status, "">, "default" | "secondary" | "destructive" | "outline"> = {
  CREATED: "secondary",
  PAID: "default",
  FULFILLED: "default",
  CANCELED: "destructive",
};

const STATUS_LABELS: Record<Exclude<Status, "">, string> = {
  CREATED: "Создан",
  PAID: "Оплачен",
  FULFILLED: "Проведён",
  CANCELED: "Отменён / Возврат",
};

function formatDateRu(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function OrdersPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("");
  const pagination = useCursorPagination();
  const { cursor } = pagination;

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["orders", { search, status, cursor }],
    queryFn: () =>
      ovx().orders.list({
        search: search || undefined,
        status: status || undefined,
        cursor,
        limit: 20,
      }),
  });
  const columns: ColumnDef<OrderRow>[] = [
    {
      accessorKey: "externalId",
      header: () => "№ чека 1С",
      cell: ({ row }) => (
        <Link className="font-medium font-mono hover:underline" href={`/orders/${row.original.id}`}>
          {row.original.externalId ?? row.original.id.slice(0, 8)}
        </Link>
      ),
    },
    {
      accessorKey: "status",
      header: () => "Статус",
      cell: ({ row }) => {
        const rowStatus = row.original.status as Exclude<Status, "">;
        return <Badge variant={STATUS_BADGE[rowStatus]}>{STATUS_LABELS[rowStatus] ?? rowStatus}</Badge>;
      },
    },
    {
      accessorKey: "amount",
      header: () => <div className="text-right">Сумма</div>,
      cell: ({ row }) => (
        <div className="text-right font-mono">
          <Money value={row.original.amount} currency={row.original.currency} />
        </div>
      ),
    },
    {
      accessorKey: "discountAmount",
      header: () => <div className="text-right">Скидка бонусами</div>,
      cell: ({ row }) => (
        <div className="text-right font-mono text-muted-foreground">
          {row.original.discountAmount > 0
            ? <Money value={row.original.discountAmount} currency={row.original.currency} />
            : "—"}
        </div>
      ),
    },
    {
      accessorKey: "createdAt",
      header: () => <div className="text-right">Дата</div>,
      cell: ({ row }) => (
        <div className="text-right text-muted-foreground whitespace-nowrap">
          {formatDateRu(row.original.createdAt)}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">
          Операции (журнал чеков)
        </h1>
        <p className="text-sm text-muted-foreground">
          Журнал чеков из 1С со списанием и начислением бонусов для контроля операций и возвратов.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm flex-1 min-w-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Поиск по № чека 1С"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              pagination.reset();
            }}
          />
        </div>
        <Select
          items={[
            { label: "Все статусы", value: "" },
            { label: "Создан", value: "CREATED" },
            { label: "Оплачен", value: "PAID" },
            { label: "Проведён", value: "FULFILLED" },
            { label: "Отменён / Возврат", value: "CANCELED" },
          ]}
          value={status}
          onValueChange={(v) => {
            setStatus(v as Status);
            pagination.reset();
          }}
        >
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Все статусы" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">Все статусы</SelectItem>
            <SelectItem value="CREATED">Создан</SelectItem>
            <SelectItem value="PAID">Оплачен</SelectItem>
            <SelectItem value="FULFILLED">Проведён</SelectItem>
            <SelectItem value="CANCELED">Отменён / Возврат</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <DataTable
        columns={columns}
        data={data?.data ?? []}
        isLoading={isLoading}
        emptyMessage="Чеков пока нет."
        pagination={{
          type: "cursor",
          canPrevious: pagination.canPrevious,
          canNext: Boolean(data?.next),
          onPrevious: pagination.previous,
          onNext: () => {
            if (data?.next) pagination.next(data.next);
          },
          pending: isFetching,
        }}
      />
    </div>
  );
}
