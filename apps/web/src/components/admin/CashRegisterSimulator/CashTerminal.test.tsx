import { describe, expect, it } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { CashTerminal } from "./CashTerminal";
import {
  type CashItem,
  type CustomerState,
} from "./types";

describe("CashTerminal — Кассовое окно 1С «Бонусная Система 24» («Домашний доктор»)", () => {
  const defaultCustomer: CustomerState = {
    phone: "+77011234567",
    isRegistered: true,
    customerId: "cust-test-1",
    memberId: "mem-test-1",
    balance: 15000,
    isFrozen: false,
    name: "Айдар Ахметов",
  };

  const defaultCartItems: CashItem[] = [
    {
      sku: "MED-OMR-M2",
      name: "Тонометр автоматический Omron M2 Basic",
      brand: "Omron",
      category: "Тонометры",
      price: 28900,
      quantity: 1,
    },
  ];

  it("1. Корректно отображает шапку 1С и аптечный фирменный стиль", () => {
    const html = renderToString(
      <CashTerminal
        customer={defaultCustomer}
        cartItems={defaultCartItems}
        discountBonus={0}
      />
    );

    expect(html).toContain("Бонусная Система 24");
    expect(html).toContain("РМК 1С 8.3");
    expect(html).toContain("Домашний доктор");
    expect(html).toContain("Смена открыта");
  });

  it("2. Отображает блок клиента, маску телефона и баланс бонусов в тенге", () => {
    const html = renderToString(
      <CashTerminal
        customer={defaultCustomer}
        cartItems={defaultCartItems}
        discountBonus={0}
      />
    );

    expect(html).toContain("Идентификация покупателя");
    expect(html).toContain("Найти / Регистрация");
    expect(html).toContain("Карта активна");
    expect(html).toContain("Айдар Ахметов");
    expect(html).toContain("Баланс бонусов");
    expect(html).toContain("15 000 ₸");
  });

  it("3. Корректно отображает статус замороженной карты покупателя", () => {
    const frozenCustomer: CustomerState = {
      ...defaultCustomer,
      isFrozen: true,
      name: "Марат Смагулов",
    };

    const html = renderToString(
      <CashTerminal
        customer={frozenCustomer}
        cartItems={defaultCartItems}
        discountBonus={0}
      />
    );

    expect(html).toContain("Карта заморожена");
    expect(html).toContain("Счет заблокирован");
  });

  it("4. Отображает позиции медтехники в чеке и быстрый каталог", () => {
    const html = renderToString(
      <CashTerminal
        customer={defaultCustomer}
        cartItems={defaultCartItems}
        discountBonus={0}
      />
    );

    expect(html).toContain("Товары в чеке (Центр медтехники)");
    expect(html).toContain("MED-OMR-M2");
    expect(html).toContain("Тонометр автоматический Omron M2 Basic");
    expect(html).toContain("28 900 ₸");

    // Быстрый каталог медтехники
    expect(html).toContain("Microlife");
    expect(html).toContain("Armed");
    expect(html).toContain("Accu-Chek");
  });

  it("5. Рассчитывает лимит скидки 50% чека и прогноз кешбэка 3%", () => {
    // Чек 28 900 ₸. Скидка бонусами: 14 000 ₸. К оплате: 14 900 ₸. Кешбэк 3%: Math.round(14900 * 0.03) = 447 ₸.
    const html = renderToString(
      <CashTerminal
        customer={defaultCustomer}
        cartItems={defaultCartItems}
        discountBonus={14000}
      />
    );

    // Лимит 50%: Math.floor(28900 * 0.5) = 14 450 ₸
    expect(html).toContain("14 450 ₸");
    // К оплате: 14 900 ₸
    expect(html).toContain("14 900 ₸");
    // Кешбэк 3%: 447 ₸
    expect(html).toContain("447 ₸");
  });

  it("6. Отображает кассовые кнопки кассира 1С и способы оплаты", () => {
    const html = renderToString(
      <CashTerminal
        customer={defaultCustomer}
        cartItems={defaultCartItems}
        discountBonus={5000}
      />
    );

    expect(html).toContain("Рассчитать скидку");
    expect(html).toContain("Пробить чек ККМ");
    expect(html).toContain("Очистить чек");
    expect(html).toContain("Банковская карта (POS)");
    expect(html).toContain("Наличные в кассу");
    expect(html).toContain("Запрашивать 4-значный SMS-код для списания бонусов (OTP)");
  });
});
