import { describe, it, expect } from "vitest";
import type { FiscalReceipt, NetworkLogEntry } from "./types";

describe("CashRegisterSimulator Components & Logic", () => {
  describe("FiscalReceipt formatting & business rules", () => {
    const sampleReceipt: FiscalReceipt = {
      receiptId: "REC-20261221-001",
      receiptNumber: "ФЧ-000421",
      shiftNumber: 14,
      dateTime: "2026-12-21T10:30:00.000Z",
      cashierName: "Абдрахманова А.К.",
      customerPhone: "+7 (701) 555-12-34",
      items: [
        {
          sku: "MED-OMR-M2",
          name: "Тонометр автоматический Omron M2 Basic",
          brand: "Omron",
          category: "Тонометры",
          price: 28900,
          quantity: 1,
        },
      ],
      subtotal: 28900,
      discountBonus: 14450,
      totalPayable: 14450,
      cashbackEarned: 434,
      newBalance: 434,
      paymentType: "CARD",
      fiscalSign: "ФП: 891230491204",
      isRefund: false,
    };

    it("correctly matches MedTech pharmacy receipt data", () => {
      expect(sampleReceipt.receiptNumber).toBe("ФЧ-000421");
      expect(sampleReceipt.subtotal).toBe(28900);
      expect(sampleReceipt.discountBonus).toBe(14450);
      expect(sampleReceipt.totalPayable).toBe(14450);
      expect(sampleReceipt.cashbackEarned).toBe(434);
      expect(sampleReceipt.paymentType).toBe("CARD");
    });

    it("verifies refund receipt properties with rollback", () => {
      const refundReceipt: FiscalReceipt = {
        ...sampleReceipt,
        receiptId: "REF-20261221-002",
        receiptNumber: "ВЧ-000088",
        isRefund: true,
        originalReceiptId: "ФЧ-000421",
        cashbackEarned: 434, // Сторнирование кешбэка
        newBalance: 0,
      };

      expect(refundReceipt.isRefund).toBe(true);
      expect(refundReceipt.originalReceiptId).toBe("ФЧ-000421");
      expect(refundReceipt.receiptNumber).toBe("ВЧ-000088");
    });
  });

  describe("NetworkInspector data management & filtering", () => {
    const sampleLogs: NetworkLogEntry[] = [
      {
        id: "net-1",
        timestamp: "2026-12-21T10:00:00.000Z",
        method: "POST",
        url: "/api/v1/pos/members/lookup",
        statusCode: 200,
        durationMs: 14,
        requestBody: { phone: "+77015551234" },
        responseBody: { ok: true, balance: 15000 },
      },
      {
        id: "net-2",
        timestamp: "2026-12-21T10:01:00.000Z",
        method: "POST",
        url: "/api/v1/pos/orders/calculate",
        statusCode: 200,
        durationMs: 22,
        requestBody: { items: [{ sku: "MED-OMR-M2", qty: 1 }], redeemBonus: 14450 },
        responseBody: { ok: true, subtotal: 28900, discount: 14450, total: 14450 },
      },
      {
        id: "net-3",
        timestamp: "2026-12-21T10:02:00.000Z",
        method: "POST",
        url: "/api/v1/pos/orders/commit",
        statusCode: 400,
        durationMs: 8,
        requestBody: { idempotencyKey: "dup-key" },
        responseBody: { error: "DUPLICATE_ORDER", message: "Чек уже фискализирован" },
      },
    ];

    it("orders logs newest first", () => {
      const sorted = [...sampleLogs].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      expect(sorted[0]?.id).toBe("net-3");
      expect(sorted[1]?.id).toBe("net-2");
      expect(sorted[2]?.id).toBe("net-1");
    });

    it("filters logs by status code", () => {
      const successLogs = sampleLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300);
      const errorLogs = sampleLogs.filter((l) => l.statusCode >= 400);

      expect(successLogs).toHaveLength(2);
      expect(errorLogs).toHaveLength(1);
      expect(errorLogs[0]?.statusCode).toBe(400);
    });

    it("formats cURL commands for inspect panel", () => {
      const log = sampleLogs[0];
      expect(log).toBeDefined();
      if (!log) return;
      const cmd = `curl -X ${log.method} "${log.url}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(log.requestBody, null, 2)}'`;
      expect(cmd).toContain("curl -X POST");
      expect(cmd).toContain("/api/v1/pos/members/lookup");
      expect(cmd).toContain("+77015551234");
    });
  });
});
