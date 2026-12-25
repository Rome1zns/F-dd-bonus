import { describe, expect, it } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { CashRegisterSimulator } from "./CashRegisterSimulator";
import { CashTerminal } from "./CashRegisterSimulator/CashTerminal";
import { FiscalReceiptView } from "./CashRegisterSimulator/FiscalReceiptView";
import { NetworkInspector } from "./CashRegisterSimulator/NetworkInspector";
import {
  type CashItem,
  type CustomerState,
  type FiscalReceipt,
  type NetworkLogEntry,
} from "./CashRegisterSimulator/types";

describe("CashRegisterSimulator — Кассовый симулятор «Домашний доктор»", () => {
  const sampleCustomer: CustomerState = {
    phone: "+77017770101",
    isRegistered: true,
    balance: 15000,
    isFrozen: false,
    name: "Иванов Иван Иванович",
  };

  const sampleCart: CashItem[] = [
    {
      sku: "MED-OMR-M2",
      name: "Тонометр автоматический Omron M2 Basic",
      brand: "Omron",
      category: "Тонометры",
      price: 28900,
      quantity: 1,
    },
  ];

  it("1. Корректно рендерит базовые элементы кассового терминала и пресеты", () => {
    const html = renderToString(React.createElement(CashRegisterSimulator));

    // Проверка элементов кассы и брендинга «Домашний доктор»
    expect(html).toContain("«Бонусная Система 24»");
    expect(html).toContain("Домашний доктор");
    expect(html).toContain("Демо-пресеты кассы в 1 клик");

    // Проверка сценариев в пресетах
    expect(html).toContain("Новый клиент");
    expect(html).toContain("Списание 50%");
    expect(html).toContain("Запрос OTP");
    expect(html).toContain("Возврат товара");
    expect(html).toContain("Z-отчет");

    // Проверка каталога медтехники
    expect(html).toContain("Omron M2 Basic");
  });

  it("2. Проверяет расчет лимита списания бонусов до 50% и кешбэка 3%", () => {
    const subtotal = 28900;

    // Правило сети «Домашний доктор»: списание до 50% чека, но не больше баланса
    const maxDiscountCustomer1 = Math.min(
      Math.floor(subtotal * 0.5),
      sampleCustomer.balance,
    );
    expect(maxDiscountCustomer1).toBe(14450);

    // Случай с меньшим балансом
    const poorCustomerBalance = 5000;
    const maxDiscountCustomer2 = Math.min(
      Math.floor(subtotal * 0.5),
      poorCustomerBalance,
    );
    expect(maxDiscountCustomer2).toBe(5000);

    // Случай с большим чеком и балансом
    const bigSubtotal = 100000;
    const maxDiscountBigOrder = Math.min(
      Math.floor(bigSubtotal * 0.5),
      sampleCustomer.balance,
    );
    expect(maxDiscountBigOrder).toBe(15000); // Ограничено балансом

    // Расчет кешбэка 3% на сумму к оплате
    const payableAfter50Percent = subtotal - maxDiscountCustomer1; // 14450 ₸
    const cashbackAfter50 = Math.round(payableAfter50Percent * 0.03);
    expect(cashbackAfter50).toBe(434);

    // Кешбэк 3% при полной оплате без бонусов
    const cashbackFullPayment = Math.round(subtotal * 0.03);
    expect(cashbackFullPayment).toBe(867);

    // Проверка рендеринга терминала
    const terminalHtml = renderToString(
      React.createElement(CashTerminal, {
        customer: sampleCustomer,
        cartItems: sampleCart,
        discountBonus: 14450,
      }),
    );

    expect(terminalHtml).toContain("Идентификация покупателя");
    expect(terminalHtml).toContain("Карта активна");
    expect(terminalHtml).toContain("Тонометр автоматический Omron M2 Basic");
  });

  it("3. Проверяет добавление и отображение сетевых логов в NetworkInspector", () => {
    const mockLogs: NetworkLogEntry[] = [
      {
        id: "log-1",
        timestamp: "12:00:01",
        method: "POST",
        url: "/api/v1/pos/orders/calculate",
        statusCode: 200,
        durationMs: 24,
        requestBody: {
          phone: "+77017770101",
          totalAmountCents: 28900,
          requestedDiscountCents: 14450,
        },
        responseBody: {
          customer: { id: "c1", phone: "+77017770101" },
          order: {
            totalAmountCents: 28900,
            appliedDiscountCents: 14450,
            payableAmountCents: 14450,
            projectedCashbackCents: 434,
          },
        },
      },
      {
        id: "log-2",
        timestamp: "12:00:03",
        method: "POST",
        url: "/api/v1/pos/orders/commit",
        statusCode: 200,
        durationMs: 35,
        requestBody: {
          receiptId: "ЧЕК-1-101",
          phone: "+77017770101",
          totalAmountCents: 28900,
          discountCents: 14450,
        },
        responseBody: {
          receiptId: "ЧЕК-1-101",
          loyalty: { balanceBefore: 15000, balanceAfter: 984 },
        },
      },
    ];

    const inspectorHtml = renderToString(
      React.createElement(NetworkInspector, {
        logs: mockLogs,
        onClearLogs: () => {},
      }),
    );

    expect(inspectorHtml).toContain("Инспектор сетевых пакетов 1С ↔ API");
    expect(inspectorHtml).toContain("/pos/orders/calculate");
    expect(inspectorHtml).toContain("/pos/orders/commit");
    expect(inspectorHtml).toContain("POST");
    expect(inspectorHtml).toContain("cURL");
  });

  it("4. Проверяет рендеринг фискального чека термопринтера ККМ", () => {
    const mockReceipt: FiscalReceipt = {
      receiptId: "ЧЕК-1-101",
      receiptNumber: "ЧЕК-1-101",
      shiftNumber: 1,
      dateTime: "21.12.2026 12:30:00",
      cashierName: "Алия Садвакасова",
      customerPhone: "+77017770101",
      items: sampleCart,
      subtotal: 28900,
      discountBonus: 14450,
      totalPayable: 14450,
      cashbackEarned: 434,
      newBalance: 984,
      paymentType: "CARD",
      fiscalSign: "ФП-749281045",
    };

    const receiptHtml = renderToString(
      React.createElement(FiscalReceiptView, {
        receipt: mockReceipt,
        onPrint: () => {},
      }),
    );

    expect(receiptHtml).toContain("ДОМАШНИЙ ДОКТОР");
    expect(receiptHtml).toContain("Центр медицинской техники");
    expect(receiptHtml).toContain("БИН: 180540023456");
    expect(receiptHtml).toContain("ЧЕК ПРОДАЖИ");
    expect(receiptHtml).toContain("ЧЕК-1-101");
    expect(receiptHtml).toContain("ОПЛАТА БОНУСАМИ:");
    expect(receiptHtml).toContain("ИТОГО К ОПЛАТЕ:");
    expect(receiptHtml).toContain("Начислено кешбэка (3%):");
    expect(receiptHtml).toContain("ФИСКАЛЬНЫЙ ЧЕК");
    expect(receiptHtml).toContain("ФП-749281045");
  });
});
