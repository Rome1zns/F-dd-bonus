import { getDb } from "@offerkit/db";
import { sendDailyReport, WhatsAppNotificationDispatcher } from "@offerkit/core/whatsapp";

// Ручной запуск вечернего отчёта. --force игнорирует тумблер отчёта.
const force = process.argv.includes("--force");
const db = getDb();
const result = await sendDailyReport(db, new WhatsAppNotificationDispatcher(), { force });

console.info(`Статус: ${result.status}`);
if (result.error) console.info(`Ошибка: ${result.error}`);
if (result.text) console.info(`\n${result.text}`);
process.exit(result.status === "FAILED" ? 1 : 0);
