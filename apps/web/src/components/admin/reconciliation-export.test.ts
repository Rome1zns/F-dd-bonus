import { describe, expect, it } from "vitest";
import {
  buildReconciliationExcelCsv,
  type ReconciliationExportRow,
} from "./reconciliation-export";

const EXPECTED_HEADER =
  "№ смены;Открыта;Закрыта;Чеков;Выручка (₸);Скидка бонусами (₸);Начислено (₸);Скидка 1С (₸);Расхождение (₸);Статус;Комментарий";

describe("buildReconciliationExcelCsv", () => {
  it("adds UTF-8 BOM and Russian headers for empty rows", () => {
    const csv = buildReconciliationExcelCsv([]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1)).toBe(EXPECTED_HEADER);
  });

  it("formats statuses in Russian and uses semicolon separator", () => {
    const rows: ReconciliationExportRow[] = [
      {
        shiftNumber: 12,
        openedAt: new Date("2026-12-22T04:00:00.000Z"),
        closedAt: new Date("2026-12-22T15:00:00.000Z"),
        receiptsCount: 25,
        totalSalesCents: 150000,
        totalDiscountPointsCents: 5000,
        totalEarnedPointsCents: 7500,
        oneCDiscountCents: 5000,
        discountDiscrepancyCents: 0,
        status: "MATCHED",
        notes: "Без замечаний",
      },
      {
        shiftNumber: 13,
        openedAt: "2026-12-23T04:00:00.000Z",
        closedAt: null,
        receiptsCount: 10,
        totalSalesCents: 80000,
        totalDiscountPointsCents: 2000,
        totalEarnedPointsCents: 4000,
        oneCDiscountCents: 2500,
        discountDiscrepancyCents: 500,
        status: "DISCREPANCY",
        notes: null,
      },
    ];

    const csv = buildReconciliationExcelCsv(rows);
    expect(csv.startsWith("\uFEFF")).toBe(true);

    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(EXPECTED_HEADER);

    const matchedCols = (lines[1] ?? "").split(";");
    expect(matchedCols[0]).toBe("12");
    expect(matchedCols[3]).toBe("25");
    expect(matchedCols[4]).toBe("150000");
    expect(matchedCols[5]).toBe("5000");
    expect(matchedCols[6]).toBe("7500");
    expect(matchedCols[7]).toBe("5000");
    expect(matchedCols[8]).toBe("0");
    expect(matchedCols[9]).toBe("Совпадает");
    expect(matchedCols[10]).toBe("Без замечаний");

    const discrepancyCols = (lines[2] ?? "").split(";");
    expect(discrepancyCols[0]).toBe("13");
    expect(discrepancyCols[2]).toBe("");
    expect(discrepancyCols[8]).toBe("500");
    expect(discrepancyCols[9]).toBe("Расхождение");
    expect(discrepancyCols[10]).toBe("");
  });

  it("properly escapes quotes, semicolons, and newlines", () => {
    const rows: ReconciliationExportRow[] = [
      {
        shiftNumber: 14,
        openedAt: "2026-12-23T04:00:00.000Z",
        closedAt: "2026-12-23T12:00:00.000Z",
        receiptsCount: 5,
        totalSalesCents: 30000,
        totalDiscountPointsCents: 1000,
        totalEarnedPointsCents: 1500,
        oneCDiscountCents: 1200,
        discountDiscrepancyCents: 200,
        status: "DISCREPANCY",
        notes: 'Чек "№1"; возврат\nтребуется проверка',
      },
    ];

    const csv = buildReconciliationExcelCsv(rows);
    expect(csv).toContain('"Чек ""№1""; возврат\nтребуется проверка"');
  });
});
