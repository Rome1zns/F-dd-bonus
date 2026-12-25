/* eslint-disable @typescript-eslint/unbound-method */
import type { Db } from "@offerkit/db";
import { describe, expect, it, vi } from "vitest";
import type { WhatsAppNotificationDispatcher } from "../whatsapp/notification-dispatcher.ts";
import {
  checkAndMaybeSendBudgetAlert,
  computeBudgetRatioBps,
  resolveBudgetAlertLevel,
} from "./budget-monitor.ts";

const { buildDailyReportDataMock } = vi.hoisted(() => ({
  buildDailyReportDataMock: vi.fn(),
}));

vi.mock("../whatsapp/daily-report.ts", () => ({
  buildDailyReportData: buildDailyReportDataMock,
}));

describe("computeBudgetRatioBps", () => {
  it("возвращает 0 при нулевой или отрицательной выручке (соотношение не определено)", () => {
    expect(computeBudgetRatioBps(1000, 0)).toBe(0);
    expect(computeBudgetRatioBps(1000, -500)).toBe(0);
  });

  it("считает отношение расхода к выручке в базисных пунктах с округлением", () => {
    expect(computeBudgetRatioBps(2600, 100000)).toBe(260); // 2.6%
    expect(computeBudgetRatioBps(1000, 100000)).toBe(100); // 1%
    expect(computeBudgetRatioBps(3333, 100000)).toBe(333); // 3.333% -> round(333.3) = 333
  });
});

describe("resolveBudgetAlertLevel", () => {
  it("границы 2.5% (250 б.п.) и 3% (300 б.п.)", () => {
    expect(resolveBudgetAlertLevel(249, 250, 300)).toBe("NONE");
    expect(resolveBudgetAlertLevel(250, 250, 300)).toBe("WARNING");
    expect(resolveBudgetAlertLevel(299, 250, 300)).toBe("WARNING");
    expect(resolveBudgetAlertLevel(300, 250, 300)).toBe("CRITICAL");
    expect(resolveBudgetAlertLevel(1000, 250, 300)).toBe("CRITICAL");
  });
});

/** Мок цепочки drizzle select().from().where().limit() для чтения настроек. */
function mockDb(settingsRow: Record<string, unknown> | undefined) {
  const insertValuesMock = vi.fn(() => ({
    onConflictDoUpdate: vi.fn(() => Promise.resolve()),
  }));
  const insertMock = vi.fn(() => ({ values: insertValuesMock }));
  const selectMock = vi.fn(() => ({
    from: () => ({
      where: () => ({
        limit: () => Promise.resolve(settingsRow ? [settingsRow] : []),
      }),
    }),
  }));
  return {
    db: { select: selectMock, insert: insertMock } as unknown as Db,
    insertValuesMock,
  };
}

function mockDispatcher(success = true) {
  return {
    notifyBudgetAlert: vi.fn(() =>
      Promise.resolve({ success, sentTo: "+77011234567", error: success ? undefined : "boom" }),
    ),
  } as unknown as WhatsAppNotificationDispatcher;
}

describe("checkAndMaybeSendBudgetAlert", () => {
  it("(a) соотношение ниже порога WARNING — алерт не отправляется", async () => {
    buildDailyReportDataMock.mockResolvedValue({
      date: "01.01.2026",
      totalRevenueKzt: 100000,
      totalBonusDiscountKzt: 1000, // 1%
      receiptCount: 10,
      newCustomersCount: 1,
    });
    const { db } = mockDb({
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      lastBudgetAlertLevel: "NONE",
      lastBudgetAlertDate: null,
      ownerPhone: "+77011234567",
    });
    const dispatcher = mockDispatcher();

    const result = await checkAndMaybeSendBudgetAlert(db, dispatcher);

    expect(result).toEqual({ level: "NONE", ratioBps: 100, sent: false });
    expect(dispatcher.notifyBudgetAlert).not.toHaveBeenCalled();
  });

  it("(b) впервые за сутки пересекает порог WARNING — отправляет и сохраняет дедуп", async () => {
    buildDailyReportDataMock.mockResolvedValue({
      date: "01.01.2026",
      totalRevenueKzt: 100000,
      totalBonusDiscountKzt: 2600, // 2.6% -> WARNING
      receiptCount: 10,
      newCustomersCount: 1,
    });
    const { db, insertValuesMock } = mockDb({
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      lastBudgetAlertLevel: "NONE",
      lastBudgetAlertDate: null,
      ownerPhone: "+77011234567",
    });
    const dispatcher = mockDispatcher();

    const result = await checkAndMaybeSendBudgetAlert(db, dispatcher);

    expect(result).toEqual({ level: "WARNING", ratioBps: 260, sent: true });
    expect(dispatcher.notifyBudgetAlert).toHaveBeenCalledWith(
      "+77011234567",
      expect.objectContaining({ level: "WARNING", date: "01.01.2026", ratioPercent: 2.6 }),
    );
    expect(insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ lastBudgetAlertLevel: "WARNING", lastBudgetAlertDate: "01.01.2026" }),
    );
  });

  it("(c) тот же день, тот же уровень WARNING — повторно не отправляет", async () => {
    buildDailyReportDataMock.mockResolvedValue({
      date: "01.01.2026",
      totalRevenueKzt: 100000,
      totalBonusDiscountKzt: 2600, // снова 2.6% -> WARNING
      receiptCount: 12,
      newCustomersCount: 1,
    });
    const { db } = mockDb({
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      lastBudgetAlertLevel: "WARNING",
      lastBudgetAlertDate: "01.01.2026",
      ownerPhone: "+77011234567",
    });
    const dispatcher = mockDispatcher();

    const result = await checkAndMaybeSendBudgetAlert(db, dispatcher);

    expect(result).toEqual({ level: "WARNING", ratioBps: 260, sent: false });
    expect(dispatcher.notifyBudgetAlert).not.toHaveBeenCalled();
  });

  it("(d) эскалация WARNING -> CRITICAL в тот же день — отправляет снова", async () => {
    buildDailyReportDataMock.mockResolvedValue({
      date: "01.01.2026",
      totalRevenueKzt: 100000,
      totalBonusDiscountKzt: 3200, // 3.2% -> CRITICAL
      receiptCount: 15,
      newCustomersCount: 2,
    });
    const { db, insertValuesMock } = mockDb({
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      lastBudgetAlertLevel: "WARNING",
      lastBudgetAlertDate: "01.01.2026",
      ownerPhone: "+77011234567",
    });
    const dispatcher = mockDispatcher();

    const result = await checkAndMaybeSendBudgetAlert(db, dispatcher);

    expect(result).toEqual({ level: "CRITICAL", ratioBps: 320, sent: true });
    expect(dispatcher.notifyBudgetAlert).toHaveBeenCalledWith(
      "+77011234567",
      expect.objectContaining({ level: "CRITICAL" }),
    );
    expect(insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({ lastBudgetAlertLevel: "CRITICAL", lastBudgetAlertDate: "01.01.2026" }),
    );
  });

  it("нужно отправить, но телефон владельца не задан — не отправляет и не обновляет дедуп", async () => {
    delete process.env.OWNER_WHATSAPP_PHONE;
    buildDailyReportDataMock.mockResolvedValue({
      date: "01.01.2026",
      totalRevenueKzt: 100000,
      totalBonusDiscountKzt: 2600,
      receiptCount: 10,
      newCustomersCount: 1,
    });
    const { db, insertValuesMock } = mockDb({
      budgetWarningThresholdBps: 250,
      budgetCriticalThresholdBps: 300,
      lastBudgetAlertLevel: "NONE",
      lastBudgetAlertDate: null,
      ownerPhone: null,
    });
    const dispatcher = mockDispatcher();

    const result = await checkAndMaybeSendBudgetAlert(db, dispatcher);

    expect(result).toEqual({ level: "WARNING", ratioBps: 260, sent: false });
    expect(dispatcher.notifyBudgetAlert).not.toHaveBeenCalled();
    expect(insertValuesMock).not.toHaveBeenCalled();
  });

  it("никогда не бросает исключение наружу при ошибке БД", async () => {
    buildDailyReportDataMock.mockRejectedValue(new Error("db down"));
    const db = { select: () => { throw new Error("db down"); } } as unknown as Db;
    const dispatcher = mockDispatcher();

    await expect(checkAndMaybeSendBudgetAlert(db, dispatcher)).resolves.toEqual({
      level: "NONE",
      ratioBps: 0,
      sent: false,
    });
  });
});
