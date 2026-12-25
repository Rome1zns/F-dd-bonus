"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ovx } from "@/lib/sdk";
import { formatKzt } from "./dashboard-chart";
import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_REASON_LABELS,
  MAX_COMMENT_LENGTH,
  adjustErrorMessage,
  parseAmount,
  toDelta,
  validateAdjustment,
  type AdjustDirection,
  type AdjustmentReason,
} from "./customers-logic";

export interface AdjustBalanceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  memberId: string;
  balance: number;
}

export function AdjustBalanceDialog(props: AdjustBalanceDialogProps) {
  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialogContent>
        {/* Форма монтируется заново при каждом открытии — состояние сбрасывается. */}
        {props.open ? <AdjustForm {...props} /> : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function AdjustForm({ onOpenChange, customerId, memberId, balance }: AdjustBalanceDialogProps) {
  const queryClient = useQueryClient();
  const [direction, setDirection] = useState<AdjustDirection>("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<AdjustmentReason | "">("");
  const [comment, setComment] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);

  const { ok, errors } = validateAdjustment({ direction, amount, reason, comment }, balance);
  const parsed = parseAmount(amount);

  const mutation = useMutation({
    mutationFn: async () => {
      if (parsed === null || reason === "") throw new Error("invalid");
      const trimmed = comment.trim();
      return ovx().customerAdmin.adjust({
        memberId,
        delta: toDelta(direction, parsed),
        reason,
        ...(trimmed ? { comment: trimmed } : {}),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customer-admin-list"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-admin-detail", customerId] }),
      ]);
      onOpenChange(false);
    },
    onError: (error: unknown) => setServerError(adjustErrorMessage(error)),
  });

  const fieldError = (text: string | undefined, touched: boolean) =>
    touched && text ? <p className="text-sm text-destructive">{text}</p> : null;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok || mutation.isPending) return;
        setServerError(null);
        mutation.mutate();
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>Корректировка баланса</AlertDialogTitle>
        <AlertDialogDescription>Текущий баланс: {formatKzt(balance)}</AlertDialogDescription>
      </AlertDialogHeader>

      <div role="group" aria-label="Направление" className="inline-flex gap-1 rounded-lg border bg-card p-1">
        {(
          [
            ["credit", "Начислить"],
            ["debit", "Списать"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={direction === value ? "default" : "ghost"}
            aria-pressed={direction === value}
            onClick={() => setDirection(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="adjust-amount">Сумма, ₸</Label>
        <Input
          id="adjust-amount"
          inputMode="numeric"
          autoComplete="off"
          value={amount}
          aria-invalid={amount !== "" && errors.amount !== undefined}
          onChange={(e) => setAmount(e.target.value)}
        />
        {fieldError(errors.amount, amount !== "")}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="adjust-reason">Причина</Label>
        <select
          id="adjust-reason"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          value={reason}
          onChange={(e) => {
            const next = ADJUSTMENT_REASONS.find((r) => r === e.target.value);
            setReason(next ?? "");
          }}
        >
          <option value="">Выберите причину</option>
          {ADJUSTMENT_REASONS.map((r) => (
            <option key={r} value={r}>
              {ADJUSTMENT_REASON_LABELS[r]}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="adjust-comment">
          Комментарий{reason === "OTHER" ? " (обязательно)" : ""}
        </Label>
        <Textarea
          id="adjust-comment"
          value={comment}
          maxLength={MAX_COMMENT_LENGTH}
          onChange={(e) => setComment(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {comment.length} / {MAX_COMMENT_LENGTH}
        </p>
        {fieldError(errors.comment, reason === "OTHER" && comment.length > 0)}
      </div>

      {serverError ? (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
          Отмена
        </Button>
        <Button type="submit" disabled={!ok || mutation.isPending}>
          {mutation.isPending ? "Сохранение…" : "Сохранить"}
        </Button>
      </div>
    </form>
  );
}
