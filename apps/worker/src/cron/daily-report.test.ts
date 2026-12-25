import { beforeEach, describe, expect, it, vi } from "vitest";
import { createJobRegistry, enqueueJob } from "@offerkit/core/jobs";
import { sendDailyReport } from "@offerkit/core/whatsapp";
import { DAILY_REPORT_JOB, nextReportRunAt, registerDailyReportHandler } from "./daily-report.ts";

vi.mock("@offerkit/core/jobs", async () => {
  const actual = await vi.importActual<object>("@offerkit/core/jobs");
  return { ...actual, enqueueJob: vi.fn(() => Promise.resolve()) };
});
vi.mock("@offerkit/core/whatsapp", () => ({
  sendDailyReport: vi.fn(),
  WhatsAppNotificationDispatcher: class {},
}));

describe("nextReportRunAt", () => {
  it("18:59 по Алматы -> сегодня 19:00", () => {
    expect(nextReportRunAt(new Date("2026-03-10T13:59:00Z")).toISOString()).toBe("2026-03-10T14:00:00.000Z");
  });
  it("ровно 19:00 -> завтра", () => {
    expect(nextReportRunAt(new Date("2026-03-10T14:00:00Z")).toISOString()).toBe("2026-03-11T14:00:00.000Z");
  });
  it("19:01 -> завтра", () => {
    expect(nextReportRunAt(new Date("2026-03-10T14:01:00Z")).toISOString()).toBe("2026-03-11T14:00:00.000Z");
  });
  it("переход через конец месяца", () => {
    expect(nextReportRunAt(new Date("2026-03-31T20:00:00Z")).toISOString()).toBe("2026-04-01T14:00:00.000Z");
  });
});

describe("registerDailyReportHandler", () => {
  beforeEach(() => vi.clearAllMocks());

  for (const status of ["SENT", "DISABLED", "FAILED"] as const) {
    it(`перепланирует следующий запуск при ${status}`, async () => {
      vi.mocked(sendDailyReport).mockResolvedValue({ status });
      const registry = createJobRegistry();
      const db = {} as never;
      registerDailyReportHandler(registry, db, {} as never);
      await registry.get(DAILY_REPORT_JOB)?.({ jobId: "j", attempt: 1, payload: {} });
      expect(enqueueJob).toHaveBeenCalledWith(db, DAILY_REPORT_JOB, {}, { runAt: expect.any(Date) as unknown });
    });
  }

  it("перепланирует и не бросает, если sendDailyReport кинул исключение", async () => {
    vi.mocked(sendDailyReport).mockRejectedValue(new Error("boom"));
    const registry = createJobRegistry();
    registerDailyReportHandler(registry, {} as never, {} as never);
    await expect(
      registry.get(DAILY_REPORT_JOB)?.({ jobId: "j", attempt: 1, payload: {} }),
    ).resolves.toBeUndefined();
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });
});
