/**
 * scripts/mock-1c/scenarios-advanced.test.ts
 *
 * Модульные тесты для продвинутых кассовых сценариев 1С ККМ (3, 4, 5, 6).
 * Проект: «Бонусная Система 24» — Центр медтехники «Домашний доктор» (Казахстан).
 */

import { describe, expect, it, vi } from "vitest";
import { Mock1CClient } from "./client.ts";
import {
  runScenarioCommit,
  runScenarioIdempotency,
  runScenarioRefund,
  runScenarioShiftClose,
  runAllAdvancedScenarios,
} from "./scenarios-advanced.ts";
import { createInitialContext, type CashSessionContext } from "./types.ts";

describe("Продвинутые сценарии кассы 1С (scripts/mock-1c/scenarios-advanced)", () => {
  describe("1. runScenarioCommit (Сценарий 3: Проведение чека покупки медтехники)", () => {
    it("успешно проводит чек покупки Тонометра Omron M2 Basic (18 000 ₸) с кешбэком 3% (540 ₸)", async () => {
      const context = createInitialContext({
        phone: "+77017770124",
        balance: 0,
        items: [
          {
            sku: "OMR-M2-BASIC",
            name: "Тонометр автоматический Omron M2 Basic",
            price: 18000,
            quantity: 1,
          },
        ],
      });

      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            receiptId: body.receiptId,
            orderId: "e2e-order-uuid-1234",
            customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
            loyalty: {
              memberId: "mem-1",
              balanceBefore: 0,
              balanceAfter: 540,
              pointsDebited: 0,
              pointsEarned: 540,
            },
            order: {
              totalAmountCents: 1800000,
              discountCents: 0,
              payableAmountCents: 1800000,
              cashbackRate: 0.03,
            },
            committedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const result = await runScenarioCommit(client, context);

      expect(result.success).toBe(true);
      expect(result.status).toBe("PASS");
      expect(result.id).toBe(3);
      expect(result.details).toContain("PAID");
      expect(result.details).toContain("540 ₸");

      // Проверка обновления контекста
      expect(context.lastReceiptId).toBeDefined();
      expect(context.committedOrderId).toBe("e2e-order-uuid-1234");
      expect(context.balance).toBe(540); // 540 ₸
      expect(context.totalPaid).toBe(18000);
    });

    it("корректно списывает бонусы в пределах лимита 50% и начисляет кешбэк от остатка оплаты", async () => {
      // Баланс клиента: 5 000 ₸, чек: 18 000 ₸. Списание: 5 000 ₸ (лимит 50% = 9 000 ₸).
      // К доплате: 13 000 ₸. Кешбэк 3%: 13 000 * 0.03 = 390 ₸.
      // Новый баланс: 5 000 - 5 000 + 390 = 390 ₸.
      const context = createInitialContext({
        phone: "+77017770124",
        balance: 5000,
        appliedDiscountCents: 5000,
        items: [
          {
            sku: "OMR-M2-BASIC",
            name: "Тонометр автоматический Omron M2 Basic",
            price: 18000,
            quantity: 1,
          },
        ],
      });

      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            receiptId: body.receiptId,
            orderId: "e2e-order-discount-uuid",
            customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
            loyalty: {
              memberId: "mem-1",
              balanceBefore: 5000,
              balanceAfter: 390,
              pointsDebited: 5000,
              pointsEarned: 390,
            },
            order: {
              totalAmountCents: 18000,
              discountCents: 5000,
              payableAmountCents: 13000,
              cashbackRate: 0.03,
            },
            committedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const result = await runScenarioCommit(client, context);

      expect(result.success).toBe(true);
      expect(context.balance).toBe(390);
      expect(context.appliedDiscountCents).toBe(5000);
      expect(context.payableAmountCents).toBe(13000);
      expect(context.projectedCashbackCents).toBe(390);
    });
  });

  describe("2. runScenarioIdempotency (Сценарий 4: Защита от дубликатов чеков)", () => {
    it("распознает дубликат чека: возвращает тот же заказ и не начисляет баллы повторно", async () => {
      const receiptId = "1C-REC-IDEMP-001";
      const context = createInitialContext({
        phone: "+77017770124",
        balance: 540,
        receiptId,
        lastReceiptId: receiptId,
        committedOrderId: "orig-order-uuid-999",
        appliedDiscountCents: 0,
        payableAmountCents: 18000,
        totalAmountCents: 18000,
      });

      const mockFetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            receiptId,
            orderId: "orig-order-uuid-999", // Тот же OrderId
            customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
            loyalty: {
              memberId: "mem-1",
              balanceBefore: 540,
              balanceAfter: 540, // Баланс не изменился!
              pointsDebited: 0,
              pointsEarned: 540,
            },
            order: {
              totalAmountCents: 18000,
              discountCents: 0,
              payableAmountCents: 18000,
              cashbackRate: 0.03,
            },
            committedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const result = await runScenarioIdempotency(client, context);

      expect(result.success).toBe(true);
      expect(result.status).toBe("PASS");
      expect(result.id).toBe(4);
      expect(context.balance).toBe(540);
      expect(result.details).toContain("Идемпотентность 1С подтверждена");
      expect(result.details).toContain("баланс остался неизменным");
    });

    it("возвращает ошибку, если в контексте отсутствует receiptId", async () => {
      const context = createInitialContext({
        phone: "+77017770124",
        receiptId: undefined,
        lastReceiptId: undefined,
      });

      const client = new Mock1CClient({ silent: true });
      const result = await runScenarioIdempotency(client, context);

      expect(result.success).toBe(false);
      expect(result.status).toBe("FAIL");
      expect(result.details).toContain("Отсутствует receiptId");
    });
  });

  describe("3. runScenarioRefund (Сценарий 5: Оформление возврата товара)", () => {
    it("проводит возврат чека: восстанавливает бонусы, аннулирует кешбэк (ROLLBACK) и откатывает баланс", async () => {
      const originalReceiptId = "1C-REC-M2-777";
      const refundReceiptId = "1C-REF-M2-777";

      // Состояние после покупки: было списано 2 000 ₸, начислен кешбэк 480 ₸, баланс 480 ₸
      const context = createInitialContext({
        phone: "+77017770124",
        balance: 480,
        receiptId: originalReceiptId,
        lastReceiptId: originalReceiptId,
        refundReceiptId,
        appliedDiscountCents: 2000,
        projectedCashbackCents: 480,
        totalAmountCents: 18000,
      });

      const mockFetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            refundReceiptId,
            orderId: "orig-order-uuid-999",
            receiptId: originalReceiptId,
            customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
            loyalty: {
              memberId: "mem-1",
              balanceBefore: 480,
              balanceAfter: 2000, // Баланс вернулся к 2 000 ₸
              pointsRestored: 2000, // +2 000 ₸ восстановлено
              pointsRevoked: 480, // -480 ₸ кешбэк аннулирован
            },
            refund: {
              returnAmountCents: 18000,
              refundCashAmountCents: 16000, // 16 000 ₸ возврат наличных
              isFullRefund: true,
              remainingOrderAmountCents: 0,
            },
            refundedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const result = await runScenarioRefund(client, context);

      expect(result.success).toBe(true);
      expect(result.status).toBe("PASS");
      expect(result.id).toBe(5);
      expect(result.details).toContain("Восстановлено списанных бонусов: +2000 ₸");
      expect(result.details).toContain("Аннулирован начисленный кешбэк (ROLLBACK): -480 ₸");
      expect(context.balance).toBe(2000); // Баланс успешно откатился
      expect(context.metadata?.["isFullRefund"]).toBe(true);
    });
  });

  describe("4. runScenarioShiftClose (Сценарий 6: Закрытие смены и фискальная сверка Z-отчета)", () => {
    it("закрывает смену с reconciliationStatus === MATCHED и расхождением 0 ₸", async () => {
      const context = createInitialContext({
        phone: "+77017770124",
        shiftNumber: 15,
        totalPaid: 18000,
        appliedDiscountCents: 0,
        metadata: { isFullRefund: false },
      });

      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            reconciliationId: "rec-shift-uuid-555",
            shiftNumber: body.shiftNumber,
            openedAt: new Date().toISOString(),
            closedAt: new Date().toISOString(),
            status: "MATCHED",
            summary: {
              totalSalesCents: 1800000,
              totalDiscountPointsCents: 0,
              totalEarnedPointsCents: 54000,
              receiptsCount: 1,
              oneCDiscountCents: 0,
              discountDiscrepancyCents: 0, // Расхождение 0 ₸
            },
            message: "Смена №15 сошлась без расхождений.",
            closedAtFormatted: "21.12.2026 20:00:00",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const result = await runScenarioShiftClose(client, context);

      expect(result.success).toBe(true);
      expect(result.status).toBe("PASS");
      expect(result.id).toBe(6);
      expect(result.details).toContain("MATCHED");
      expect(result.details).toContain("Расхождение: 0 ₸");
      expect(context.reconciliationId).toBe("rec-shift-uuid-555");
    });
  });

  describe("5. runAllAdvancedScenarios (Комплексный прогон продвинутых сценариев)", () => {
    it("последовательно выполняет все 4 продвинутых сценария", async () => {
      const context = createInitialContext({
        phone: "+77017770124",
        balance: 0,
        items: [
          {
            sku: "OMR-M2-BASIC",
            name: "Тонометр автоматический Omron M2 Basic",
            price: 18000,
            quantity: 1,
          },
        ],
      });

      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};

        if (url.includes("/pos/orders/commit")) {
          // Чек покупки или дубль
          return new Response(
            JSON.stringify({
              receiptId: body.receiptId,
              orderId: "flow-order-uuid-888",
              customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
              loyalty: {
                memberId: "mem-1",
                balanceBefore: 0,
                balanceAfter: 540,
                pointsDebited: 0,
                pointsEarned: 540,
              },
              order: {
                totalAmountCents: 18000,
                discountCents: 0,
                payableAmountCents: 18000,
                cashbackRate: 0.03,
              },
              committedAt: new Date().toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        if (url.includes("/pos/orders/refund")) {
          return new Response(
            JSON.stringify({
              refundReceiptId: body.refundReceiptId,
              orderId: "flow-order-uuid-888",
              receiptId: body.receiptId,
              customer: { id: "cust-1", phone: "+77017770124", name: "Кайрат" },
              loyalty: {
                memberId: "mem-1",
                balanceBefore: 540,
                balanceAfter: 0,
                pointsRestored: 0,
                pointsRevoked: 540,
              },
              refund: {
                returnAmountCents: 18000,
                refundCashAmountCents: 18000,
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
              reconciliationId: "rec-flow-uuid-999",
              shiftNumber: body.shiftNumber,
              openedAt: new Date().toISOString(),
              closedAt: new Date().toISOString(),
              status: "MATCHED",
              summary: {
                totalSalesCents: 0,
                totalDiscountPointsCents: 0,
                totalEarnedPointsCents: 0,
                receiptsCount: 0,
                oneCDiscountCents: 0,
                discountDiscrepancyCents: 0,
              },
              message: "Смена сошлась без расхождений.",
              closedAtFormatted: "21.12.2026 21:00:00",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }

        return new Response("Not Found", { status: 404 });
      });

      const client = new Mock1CClient({
        baseUrl: "http://mock.pos",
        silent: true,
        customFetch: mockFetch as unknown as typeof fetch,
      });

      const results = await runAllAdvancedScenarios(client, context);

      expect(results.length).toBe(4);
      expect(results.every((r) => r.success)).toBe(true);
      expect(results.map((r) => r.id)).toEqual([3, 4, 5, 6]);
    });
  });
});
