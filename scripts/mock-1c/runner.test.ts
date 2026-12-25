/**
 * scripts/mock-1c/runner.test.ts
 *
 * Юнит-тесты для CLI-раннера и оркестратора сценариев кассы 1С ККМ.
 * Проект: «Бонусная Система 24» — Центр медтехники «Домашний доктор».
 */

import { describe, expect, it, vi } from "vitest";
import {
  calculateCashback3Percent,
  createInitialContext,
  formatScenarioSummaryTable,
  parseCliArgs,
  type CashSessionContext,
  type ScenarioResult,
} from "./types.ts";
import { Mock1CClient } from "./client.ts";
import { runAllScenarios, BANNER } from "../test-1c-mock.ts";

describe("Раннер автотестирования кассы 1С (scripts/mock-1c)", () => {
  describe("1. Инициализация контекста CashSessionContext", () => {
    it("корректно создает начальный контекст с дефолтными значениями", () => {
      const ctx = createInitialContext();

      expect(ctx.phone).toMatch(/^\+77\d{9}$/);
      expect(ctx.rawPhone).toMatch(/^8701\d{7}$/);
      expect(ctx.receiptId).toContain("1C-ЧЕК-");
      expect(ctx.refundReceiptId).toContain("1C-ВОЗВРАТ-");
      expect(ctx.shiftNumber).toBeGreaterThan(0);
      expect(ctx.initialBalance).toBe(0);
      expect(ctx.items.length).toBe(2);

      // Проверка медтехники
      expect(ctx.items[0]?.name).toContain("Omron");
      expect(ctx.items[1]?.name).toContain("Microlife");

      // Суммы чека: 28 900 + 18 500 = 47 400 ₸
      expect(ctx.totalAmountCents).toBe(47400);
      // Лимит 50%: 23 700 ₸
      expect(ctx.maxDiscountCents).toBe(23700);
      expect(ctx.appliedDiscountCents).toBe(0);
      expect(ctx.payableAmountCents).toBe(47400);
      // Кешбэк 3% от 47 400 = 1422 ₸
      expect(ctx.projectedCashbackCents).toBe(1422);
    });

    it("позволяет переопределять номер телефона и номер смены", () => {
      const customPhone = "+77059998877";
      const customShift = 88;
      const ctx = createInitialContext({
        phone: customPhone,
        shiftNumber: customShift,
      });

      expect(ctx.phone).toBe(customPhone);
      expect(ctx.shiftNumber).toBe(88);
      expect(ctx.receiptId).toContain("1C-ЧЕК-88-");
    });
  });

  describe("2. Вычисление кешбэка (3% с Math.round)", () => {
    it("точно вычисляет 3% кешбэка с математическим округлением до целого тенге", () => {
      // 10 000 ₸ * 0.03 = 300 ₸
      expect(calculateCashback3Percent(10000)).toBe(300);

      // 47 400 ₸ * 0.03 = 1422 ₸
      expect(calculateCashback3Percent(47400)).toBe(1422);

      // 1234 ₸ * 0.03 = 37.02 -> 37 ₸
      expect(calculateCashback3Percent(1234)).toBe(37);

      // 1250 ₸ * 0.03 = 37.5 -> 38 ₸ (округление вверх)
      expect(calculateCashback3Percent(1250)).toBe(38);

      // 0 ₸ -> 0 ₸
      expect(calculateCashback3Percent(0)).toBe(0);

      // Отрицательная сумма -> 0 ₸
      expect(calculateCashback3Percent(-500)).toBe(0);
    });
  });

  describe("3. Парсинг CLI-аргументов (parseCliArgs)", () => {
    it("возвращает параметры по умолчанию при пустом argv", () => {
      const args = parseCliArgs([]);
      expect(args.baseUrl).toBeDefined();
      expect(args.phone).toBe("87017770124");
      expect(args.silent).toBe(false);
      expect(args.help).toBe(false);
    });

    it("корректно парсит флаги с пробелами: --base-url http://host:4000 --phone +77021112233 --silent", () => {
      const args = parseCliArgs([
        "--base-url",
        "http://host:4000",
        "--api-key",
        "custom-test-key",
        "--phone",
        "+77021112233",
        "--silent",
      ]);

      expect(args.baseUrl).toBe("http://host:4000");
      expect(args.apiKey).toBe("custom-test-key");
      expect(args.phone).toBe("+77021112233");
      expect(args.silent).toBe(true);
      expect(args.help).toBe(false);
    });

    it("корректно парсит флаги через знак равенства: --base-url=http://host:5000", () => {
      const args = parseCliArgs([
        "--base-url=http://host:5000",
        "--api-key=key-123",
        "--phone=87085554433",
        "-s",
        "-h",
      ]);

      expect(args.baseUrl).toBe("http://host:5000");
      expect(args.apiKey).toBe("key-123");
      expect(args.phone).toBe("87085554433");
      expect(args.silent).toBe(true);
      expect(args.help).toBe(true);
    });
  });

  describe("4. Форматирование сводной таблицы (formatScenarioSummaryTable)", () => {
    it("формирует читаемую ASCII-таблицу со всеми строками сценариев", () => {
      const mockResults: ScenarioResult[] = [
        {
          id: 1,
          name: "Сценарий 1: /lookup",
          status: "PASS",
          durationMs: 12.4,
          details: "Клиент найден",
        },
        {
          id: 2,
          name: "Сценарий 2: /calculate",
          status: "FAIL",
          durationMs: 25.1,
          details: "Ошибка расчета",
          error: new Error("Тестовая ошибка"),
        },
      ];

      const table = formatScenarioSummaryTable(mockResults);

      expect(table).toContain("Название кассового сценария 1С");
      expect(table).toContain("Сценарий 1: /lookup");
      expect(table).toContain("PASS ✅");
      expect(table).toContain("12 мс");
      expect(table).toContain("Сценарий 2: /calculate");
      expect(table).toContain("FAIL ❌");
      expect(table).toContain("25 мс");
    });
  });

  describe("5. Баннер и константы", () => {
    it("содержит корректный заголовок «Бонусная Система 24» и «Домашний доктор»", () => {
      expect(BANNER).toContain("«Бонусная Система 24»");
      expect(BANNER).toContain("Домашний доктор");
      expect(BANNER).toContain("1С ККМ");
    });
  });

  describe("6. Сквозной прогон всех 6 сценариев (runAllScenarios) с моком", () => {
    it("успешно выполняет все 6 шагов и формирует положительный отчет", async () => {
      const ctx = createInitialContext({ phone: "87017770124" });

      // Создаем мок-клиент с эмуляцией ответов всех 6 эндпоинтов
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};

        if (url.includes("/pos/customers/lookup")) {
          return new Response(
            JSON.stringify({
              customer: {
                id: "c-uuid-111",
                phone: "+77017770124",
                name: "Айгуль Серикова",
                isNew: true,
              },
              loyalty: {
                memberId: "m-uuid-222",
                balance: 0,
                lifetimePoints: 0,
                isFrozen: false,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/pos/orders/calculate")) {
          const totalCents = body.totalAmountCents ?? ctx.totalAmountCents;
          const discountCents = body.requestedDiscountCents ?? 0;
          const payableCents = totalCents - discountCents;
          const cashbackCents = Math.round(payableCents * 0.03);

          return new Response(
            JSON.stringify({
              customer: { id: "c-uuid-111", phone: "+77017770124", name: "Айгуль" },
              loyalty: { memberId: "m-uuid-222", balance: 0, isFrozen: false },
              order: {
                totalAmountCents: totalCents,
                maxDiscountCents: 0,
                appliedDiscountCents: discountCents,
                payableAmountCents: payableCents,
                projectedCashbackCents: cashbackCents,
                cashbackRate: 0.03,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/pos/orders/commit")) {
          const totalCents = body.totalAmountCents ?? ctx.totalAmountCents;
          const discountCents = body.discountCents ?? 0;
          const payableCents = totalCents - discountCents;
          const cashbackCents = Math.round(payableCents * 0.03);

          return new Response(
            JSON.stringify({
              receiptId: body.receiptId,
              orderId: "ord-uuid-333",
              customer: { id: "c-uuid-111", phone: "+77017770124", name: "Айгуль" },
              loyalty: {
                memberId: "m-uuid-222",
                balanceBefore: 0,
                balanceAfter: cashbackCents,
                pointsDebited: discountCents,
                pointsEarned: cashbackCents,
              },
              order: {
                totalAmountCents: totalCents,
                discountCents,
                payableAmountCents: payableCents,
                cashbackRate: 0.03,
              },
              committedAt: new Date().toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/pos/orders/refund")) {
          const totalCents = ctx.totalAmountCents;
          const cashbackCents = Math.round(totalCents * 0.03);

          return new Response(
            JSON.stringify({
              refundReceiptId: body.refundReceiptId,
              orderId: "ord-uuid-333",
              receiptId: body.receiptId,
              customer: { id: "c-uuid-111", phone: "+77017770124", name: "Айгуль" },
              loyalty: {
                memberId: "m-uuid-222",
                balanceBefore: cashbackCents,
                balanceAfter: 0,
                pointsRestored: 0,
                pointsRevoked: cashbackCents,
              },
              refund: {
                returnAmountCents: totalCents,
                refundCashAmountCents: totalCents,
                isFullRefund: true,
                remainingOrderAmountCents: 0,
              },
              refundedAt: new Date().toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/pos/shifts/close")) {
          return new Response(
            JSON.stringify({
              reconciliationId: "rec-uuid-444",
              shiftNumber: body.shiftNumber,
              openedAt: new Date().toISOString(),
              closedAt: new Date().toISOString(),
              status: "MATCHED",
              summary: {
                totalSalesCents: ctx.totalAmountCents,
                totalDiscountPointsCents: 0,
                totalEarnedPointsCents: Math.round(ctx.totalAmountCents * 0.03),
                receiptsCount: 1,
                oneCDiscountCents: 0,
                discountDiscrepancyCents: 0,
              },
              message: "Смена успешно сведена без расхождений",
              closedAtFormatted: "21.12.2026 19:00:00",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response("Not Found", { status: 404 });
      });

      const client = new Mock1CClient({
        baseUrl: "http://test.local",
        apiKey: "test-api-key",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const report = await runAllScenarios(client, ctx);

      expect(report.success).toBe(true);
      expect(report.results.length).toBe(6);
      expect(report.results.every((r) => r.status === "PASS")).toBe(true);
      expect(ctx.customerId).toBe("c-uuid-111");
      expect(ctx.memberId).toBe("m-uuid-222");
      expect(ctx.committedOrderId).toBe("ord-uuid-333");
      expect(ctx.reconciliationId).toBe("rec-uuid-444");
    });

    it("останавливает выполнение при ошибке первого сценария", async () => {
      const ctx = createInitialContext();
      const mockFailFetch = vi.fn(async () => {
        return new Response(JSON.stringify({ error: "Касса 1С недоступна" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        });
      });

      const client = new Mock1CClient({
        baseUrl: "http://fail.local",
        apiKey: "test-api-key",
        silent: true,
        customFetch: mockFailFetch as unknown as typeof fetch,
      });

      const report = await runAllScenarios(client, ctx);

      expect(report.success).toBe(false);
      expect(report.results.length).toBe(1);
      expect(report.results[0]?.status).toBe("FAIL");
      expect(report.results[0]?.details).toContain("Ошибка");
    });
  });
});
