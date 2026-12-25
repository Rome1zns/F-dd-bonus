import type { Db } from "@offerkit/db";
import type { WhatsAppNotificationDispatcher } from "./notification-dispatcher.ts";
import { describe, expect, it, vi } from "vitest";
import {
  buildDailyReportData,
  getDayWindow,
  handleInboundWhatsAppMessage,
  isBalanceCommand,
  REPORT_TIME_ZONE,
  sendDailyReport,
} from "./daily-report.ts";
import { formatBalanceReplyMessage } from "./templates.ts";

describe("getDayWindow", () => {
  it("границы суток Алматы (UTC+5)", () => {
    const w = getDayWindow(new Date("2026-03-10T12:00:00Z"), REPORT_TIME_ZONE);
    expect(w.start.toISOString()).toBe("2026-03-09T19:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-03-10T19:00:00.000Z");
    expect(w.label).toBe("10.03.2026");
  });
  it("23:59 по Алматы еще текущие сутки, 00:00 уже следующие", () => {
    expect(getDayWindow(new Date("2026-03-10T18:59:59Z")).label).toBe("10.03.2026");
    expect(getDayWindow(new Date("2026-03-10T19:00:00Z")).label).toBe("11.03.2026");
  });
  it("UTC-время после 19:00 относится к следующим суткам Алматы (смена года)", () => {
    const w = getDayWindow(new Date("2026-12-31T20:00:00Z"));
    expect(w.label).toBe("01.01.2027");
    expect(w.start.toISOString()).toBe("2026-12-31T19:00:00.000Z");
  });
});

describe("isBalanceCommand", () => {
  it.each(["Баланс", "  баланс ", "БАЛАНС!", "мой баланс", "Balance", "баланс?"])(
    "распознает %s",
    (t) => expect(isBalanceCommand(t)).toBe(true),
  );
  it.each(["", "привет", "баланс бонусов на карте 123", "спасибо"])("не распознает %s", (t) =>
    expect(isBalanceCommand(t)).toBe(false),
  );
});

/** Мок цепочки drizzle: select().from().where() -> rows (с .limit()). */
function mockDb(queues: unknown[][]): Db {
  const select = vi.fn(() => {
    const rows = queues.shift() ?? [];
    interface Chain {
      from: () => Chain;
      where: () => Chain;
      limit: () => Promise<unknown[]>;
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>;
    }
    const chain: Chain = {
      from: () => chain,
      where: () => chain,
      limit: () => Promise.resolve(rows),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve(rows).then(res, rej),
    };
    return chain;
  });
  return { select } as unknown as Db;
}

describe("buildDailyReportData", () => {
  it("суммирует выручку, скидки и учитывает частичные возвраты", async () => {
    const db = mockDb([
      [
        { amount: 10000, discountAmount: 2000, metadata: {} },
        {
          amount: 5000,
          discountAmount: 1000,
          metadata: { refunds: [{ refundCashAmountCents: 800, pointsRestored: 200 }] },
        },
      ],
      [{ value: 3 }],
    ]);
    const data = await buildDailyReportData(db, { now: new Date("2026-03-10T12:00:00Z") });
    expect(data).toEqual({
      date: "10.03.2026",
      totalRevenueKzt: 8000 + 3200,
      totalBonusDiscountKzt: 2000 + 800,
      receiptCount: 2,
      newCustomersCount: 3,
    });
  });
});

describe("handleInboundWhatsAppMessage", () => {
  it("не команда -> handled=false", async () => {
    expect(await handleInboundWhatsAppMessage(mockDb([]), { from: "77011234567", text: "привет" })).toEqual({
      handled: false,
    });
  });
  it("Баланс для известного клиента", async () => {
    const db = mockDb([[{ id: "c1" }], [{ balance: 1500 }]]);
    const r = await handleInboundWhatsAppMessage(db, { from: "77011234567@s.whatsapp.net", text: "Баланс" });
    expect(r).toEqual({ handled: true, reply: formatBalanceReplyMessage(1500) });
    expect(r.reply).toContain("Ваш баланс: 1500 бонусов. Вы можете оплатить до 15% чека");
  });
  it("неизвестный клиент -> вежливый ответ с нулевым балансом", async () => {
    const r = await handleInboundWhatsAppMessage(mockDb([[]]), { from: "77011234567", text: "баланс" });
    expect(r.handled).toBe(true);
    expect(r.reply).toContain("0 бонусов");
  });
});

describe("sendDailyReport", () => {
  const dispatcher = (success: boolean) =>
    ({
      notifyDailyReport: vi.fn(() =>
        Promise.resolve({ success, sentTo: "x", error: success ? undefined : "boom" }),
      ),
    }) as unknown as WhatsAppNotificationDispatcher;

  it("DISABLED без force", async () => {
    const db = mockDb([[{ enabled: false, ownerPhone: "+77011234567" }]]);
    expect((await sendDailyReport(db, dispatcher(true))).status).toBe("DISABLED");
  });
  it("NO_OWNER_PHONE", async () => {
    delete process.env.OWNER_WHATSAPP_PHONE;
    const db = mockDb([[{ enabled: true, ownerPhone: null }]]);
    expect((await sendDailyReport(db, dispatcher(true))).status).toBe("NO_OWNER_PHONE");
  });
  it("SENT и FAILED", async () => {
    const mk = () => mockDb([[{ enabled: true, ownerPhone: "+77011234567" }], [], [{ value: 0 }]]);
    const ok = await sendDailyReport(mk(), dispatcher(true));
    expect(ok.status).toBe("SENT");
    expect(ok.text).toContain("Вечерний отчет");
    const bad = await sendDailyReport(mk(), dispatcher(false));
    expect(bad.status).toBe("FAILED");
  });
  it("не бросает при ошибке БД", async () => {
    const db = { select: () => { throw new Error("db down"); } } as unknown as Db;
    expect(await sendDailyReport(db, dispatcher(true))).toMatchObject({ status: "FAILED", error: "db down" });
  });
});
