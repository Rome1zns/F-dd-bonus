import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { PresetButtons } from "./PresetButtons";
import type { CustomerState, FiscalReceipt, NetworkLogEntry } from "./types";

describe("PresetButtons — Панель пресетов кассового симулятора «Домашний доктор»", () => {
  it("1. Корректно рендерит все 6 пресетов с названиями и бейджами", () => {
    const html = renderToString(
      <PresetButtons shiftNumber={12} />,
    );

    // Заголовок панели
    expect(html).toContain("Демо-пресеты кассы в 1 клик");
    expect(html).toContain("Домашний доктор");
    expect(html).toContain("Смена №12");

    // 1. Новый клиент
    expect(html).toContain("Новый клиент");
    expect(html).toContain("Кешбэк 3%");
    expect(html).toContain("Microlife");

    // 2. Списание 50%
    expect(html).toContain("Списание 50%");
    expect(html).toContain("Макс. скидка 50%");
    expect(html).toContain("Omron");

    // 3. Запрос OTP
    expect(html).toContain("Запрос OTP");
    expect(html).toContain("WhatsApp OTP");

    // 4. Дубль чека
    expect(html).toContain("Дубль чека");
    expect(html).toContain("Идемпотентность 1С");
    expect(html).toContain("Дубликат (Idempotency)");

    // 5. Возврат товара
    expect(html).toContain("Возврат товара");
    expect(html).toContain("ROLLBACK баллов");

    // 6. Z-отчет
    expect(html).toContain("Z-отчет");
    expect(html).toContain("Сверка MATCHED");
    expect(html).toContain("Z-отчет / Смена");
  });

  it("2. Отображает состояние блокировки (disabled)", () => {
    const html = renderToString(
      <PresetButtons disabled={true} activePreset="redeem-50" />,
    );

    // Все кнопки должны быть disabled
    expect(html).toContain("disabled");
    expect(html).toContain("Выполняется...");
  });

  it("3. Поддерживает коллбэки автономного режима", () => {
    const onLogNetwork = vi.fn<(entry: NetworkLogEntry) => void>();
    const onReceiptGenerated = vi.fn<(receipt: FiscalReceipt) => void>();
    const onCustomerUpdate = vi.fn<(c: CustomerState) => void>();
    const onRunPreset = vi.fn<(key: string) => void>();

    const html = renderToString(
      <PresetButtons
        onRunPreset={onRunPreset}
        onLogNetwork={onLogNetwork}
        onReceiptGenerated={onReceiptGenerated}
        onCustomerUpdate={onCustomerUpdate}
        activePreset={null}
      />,
    );

    expect(html).toContain("Демо-пресеты кассы в 1 клик");
  });

  it("4. Содержит подсказки ко всем проверяемым API маршрутам", () => {
    const html = renderToString(<PresetButtons />);

    // Проверяем наличие сценариев тестирования
    expect(html).toContain("new-customer");
    expect(html).toContain("redeem-50");
    expect(html).toContain("request-otp");
    expect(html).toContain("receipt-double");
    expect(html).toContain("refund-order");
    expect(html).toContain("close-shift");
  });
});
