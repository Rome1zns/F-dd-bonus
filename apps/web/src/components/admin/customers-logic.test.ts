import { describe, expect, it } from "vitest";
import {
  adjustErrorMessage,
  normalizePhoneSearch,
  parseAmount,
  signedAmount,
  toDelta,
  toSearchQuery,
  transactionReasonLabel,
  validateAdjustment,
  type AdjustmentForm,
} from "./customers-logic";

const base: AdjustmentForm = { direction: "credit", amount: "500", reason: "PROMO", comment: "" };

describe("customers-logic", () => {
  it("метки типов операций по-русски", () => {
    expect(transactionReasonLabel("EARN")).toBe("Начисление");
    expect(transactionReasonLabel("REDEEM")).toBe("Списание");
    expect(transactionReasonLabel("ADJUSTMENT")).toBe("Корректировка");
    expect(transactionReasonLabel("EXPIRY")).toBe("Сгорание");
    expect(transactionReasonLabel("ROLLBACK")).toBe("Возврат");
  });

  it("нормализует поиск", () => {
    expect(normalizePhoneSearch(" +7 (701) abc 777 ")).toBe("+7 (701)  777");
    expect(toSearchQuery("+7 701 777")).toBe("+7701777");
    expect(toSearchQuery("8 701")).toBe("8701");
    expect(toSearchQuery("abc")).toBeUndefined();
  });

  it("разбирает сумму и считает дельту", () => {
    expect(parseAmount("1 500")).toBe(1500);
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("1.5")).toBeNull();
    expect(parseAmount("-3")).toBeNull();
    expect(toDelta("credit", 100)).toBe(100);
    expect(toDelta("debit", 100)).toBe(-100);
  });

  it("валидирует форму", () => {
    expect(validateAdjustment(base, 0).ok).toBe(true);
    expect(validateAdjustment({ ...base, reason: "" }, 0).errors.reason).toBeDefined();
    expect(validateAdjustment({ ...base, amount: "" }, 0).errors.amount).toBeDefined();
    expect(validateAdjustment({ ...base, direction: "debit", amount: "600" }, 500).errors.amount).toBeDefined();
    expect(validateAdjustment({ ...base, direction: "debit", amount: "500" }, 500).ok).toBe(true);
  });

  it("комментарий обязателен для «Другое» и ограничен 500 символами", () => {
    expect(validateAdjustment({ ...base, reason: "OTHER", comment: "  " }, 0).errors.comment).toBeDefined();
    expect(validateAdjustment({ ...base, reason: "OTHER", comment: "ок" }, 0).ok).toBe(true);
    expect(validateAdjustment({ ...base, comment: "а".repeat(501) }, 0).errors.comment).toBeDefined();
    expect(validateAdjustment({ ...base, comment: "а".repeat(500) }, 0).ok).toBe(true);
  });

  it("ошибки сервера по-русски", () => {
    expect(adjustErrorMessage({ code: "FORBIDDEN" })).toContain("Владелец");
    expect(adjustErrorMessage({ message: "Баланс не может быть отрицательным" })).toContain("Баланс");
    expect(adjustErrorMessage(new Error("boom"))).toContain("Не удалось");
  });

  it("знаковая сумма", () => {
    expect(signedAmount(1500)).toBe("+1\u00A0500\u00A0₸");
    expect(signedAmount(-200)).toBe("-200\u00A0₸");
  });
});
