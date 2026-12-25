// Чистая логика экрана «Клиенты» (без DOM и сети).

export type AdjustmentReason = "COMPENSATION" | "CASHIER_ERROR" | "PROMO" | "OTHER";
export type AdjustDirection = "credit" | "debit";

export const ADJUSTMENT_REASONS: readonly AdjustmentReason[] = [
  "COMPENSATION",
  "CASHIER_ERROR",
  "PROMO",
  "OTHER",
];

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  COMPENSATION: "Компенсация",
  CASHIER_ERROR: "Ошибка кассы",
  PROMO: "Промо",
  OTHER: "Другое",
};

export const MAX_COMMENT_LENGTH = 500;

const TRANSACTION_LABELS: Record<string, string> = {
  EARN: "Начисление",
  REDEEM: "Списание",
  ADJUSTMENT: "Корректировка",
  EXPIRY: "Сгорание",
  ROLLBACK: "Возврат",
};

export function transactionReasonLabel(reason: string): string {
  return TRANSACTION_LABELS[reason] ?? reason;
}

export function adjustmentReasonLabel(reason: AdjustmentReason | null): string | null {
  return reason ? ADJUSTMENT_REASON_LABELS[reason] : null;
}

/** Оставляет в поиске только допустимые символы: цифры, «+», пробелы, скобки и дефисы. */
export function normalizePhoneSearch(raw: string): string {
  return raw.replace(/[^\d+\s()-]/g, "").trim();
}

/** Поисковая строка для сервера: только цифры и ведущий «+»; пустая → undefined. */
export function toSearchQuery(raw: string): string | undefined {
  const cleaned = normalizePhoneSearch(raw);
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 0) return undefined;
  return cleaned.startsWith("+") ? `+${digits}` : digits;
}

/** Сумма из строки: только целое число > 0, иначе null. */
export function parseAmount(raw: string): number | null {
  const trimmed = raw.replace(/\s/g, "");
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Направление + сумма → знаковая дельта для сервера. */
export function toDelta(direction: AdjustDirection, amount: number): number {
  return direction === "debit" ? -amount : amount;
}

export interface AdjustmentForm {
  direction: AdjustDirection;
  amount: string;
  reason: AdjustmentReason | "";
  comment: string;
}

export interface AdjustmentErrors {
  amount?: string;
  reason?: string;
  comment?: string;
}

export function validateAdjustment(
  form: AdjustmentForm,
  currentBalance: number,
): { ok: boolean; errors: AdjustmentErrors } {
  const errors: AdjustmentErrors = {};
  const amount = parseAmount(form.amount);
  if (amount === null) {
    errors.amount = "Введите целую сумму больше нуля";
  } else if (form.direction === "debit" && amount > currentBalance) {
    errors.amount = "Нельзя списать больше текущего баланса";
  }
  if (form.reason === "") {
    errors.reason = "Выберите причину";
  }
  const comment = form.comment.trim();
  if (comment.length > MAX_COMMENT_LENGTH) {
    errors.comment = `Не более ${MAX_COMMENT_LENGTH} символов`;
  } else if (form.reason === "OTHER" && comment.length === 0) {
    errors.comment = "Для причины «Другое» комментарий обязателен";
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/** Русское сообщение об ошибке сервера. */
export function adjustErrorMessage(error: unknown): string {
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const code = typeof record["code"] === "string" ? record["code"] : "";
  const message = typeof record["message"] === "string" ? record["message"] : "";
  if (code === "FORBIDDEN") return "Недостаточно прав: корректировать баланс может только Владелец";
  if (code === "UNAUTHORIZED") return "Сессия истекла, войдите заново";
  if (code === "NOT_FOUND") return "Клиент не найден";
  if (/[а-яё]/i.test(message)) return message;
  if (code === "BAD_REQUEST") return "Проверьте введённые данные";
  return "Не удалось выполнить операцию. Попробуйте ещё раз";
}

export function signedAmount(delta: number): string {
  const digits = String(Math.abs(Math.round(delta))).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
  return `${delta > 0 ? "+" : delta < 0 ? "-" : ""}${digits}\u00A0₸`;
}
