export interface ReconciliationExportRow {
  shiftNumber: number;
  openedAt: Date | string;
  closedAt: Date | string | null;
  receiptsCount: number;
  totalSalesCents: number;
  totalDiscountPointsCents: number;
  totalEarnedPointsCents: number;
  oneCDiscountCents: number;
  discountDiscrepancyCents: number;
  status: string;
  notes: string | null;
}

const RECONCILIATION_HEADERS = [
  "№ смены",
  "Открыта",
  "Закрыта",
  "Чеков",
  "Выручка (₸)",
  "Скидка бонусами (₸)",
  "Начислено (₸)",
  "Скидка 1С (₸)",
  "Расхождение (₸)",
  "Статус",
  "Комментарий",
] as const;

const UTF8_BOM = "\uFEFF";
const CSV_SEPARATOR = ";";

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (
    str.includes(CSV_SEPARATOR) ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDateForExcel(value: Date | string | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function translateReconciliationStatus(status: string): string {
  switch (status) {
    case "MATCHED":
      return "Совпадает";
    case "DISCREPANCY":
      return "Расхождение";
    case "PENDING":
      return "В ожидании";
    default:
      return status;
  }
}

export function buildReconciliationExcelCsv(rows: ReconciliationExportRow[]): string {
  const lines: string[] = [RECONCILIATION_HEADERS.map(escapeCsvCell).join(CSV_SEPARATOR)];

  for (const row of rows) {
    const line = [
      row.shiftNumber,
      formatDateForExcel(row.openedAt),
      formatDateForExcel(row.closedAt),
      row.receiptsCount,
      row.totalSalesCents,
      row.totalDiscountPointsCents,
      row.totalEarnedPointsCents,
      row.oneCDiscountCents,
      row.discountDiscrepancyCents,
      translateReconciliationStatus(row.status),
      row.notes ?? "",
    ]
      .map(escapeCsvCell)
      .join(CSV_SEPARATOR);
    lines.push(line);
  }

  return `${UTF8_BOM}${lines.join("\r\n")}`;
}

export function downloadReconciliationExcel(
  rows: ReconciliationExportRow[],
  filename = `reconciliations-${new Date().toISOString().slice(0, 10)}.csv`,
): void {
  const csv = buildReconciliationExcelCsv(rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
