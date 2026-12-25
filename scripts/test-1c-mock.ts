#!/usr/bin/env tsx
/**
 * scripts/test-1c-mock.ts
 *
 * Главный CLI-раннер сквозного эмулятора кассового терминала 1С ККМ.
 * Проект: «Бонусная Система 24» — Центр медтехники «Домашний доктор» (Казахстан).
 * Команда запуска: pnpm run test:1c-mock
 */

import { Mock1CClient } from "./mock-1c/client.ts";
import {
  runScenario1Lookup,
  runScenario2Calculate,
  runScenario3Commit,
} from "./mock-1c/scenarios-basic.ts";
import {
  runScenario4IdempotentCommit,
  runScenario5Refund,
  runScenario6ShiftClose,
} from "./mock-1c/scenarios-advanced.ts";
import {
  createInitialContext,
  formatScenarioSummaryTable,
  parseCliArgs,
  type CashSessionContext,
  type CliArgs,
  type ScenarioResult,
} from "./mock-1c/types.ts";

export const BANNER = `
============================================================
 🏥  «Бонусная Система 24» — Сквозной эмулятор кассы 1С ККМ
     Центр медтехники «Домашний доктор» (Казахстан)
============================================================
`.trim();

export function printHelp(): void {
  console.log(BANNER);
  console.log(`
Использование:
  pnpm run test:1c-mock [опции]

Опции:
  --base-url, -u <url>     Базовый URL шлюза POS API (по умолчанию: http://localhost:3000)
  --api-key, -k <key>      API-ключ интеграции 1С (x-api-key)
  --phone, -p <phone>      Тестовый номер телефона покупателя (по умолчанию: 87017770124)
  --silent, -s             Отключить подробные логи HTTP-запросов 1С
  --help, -h               Показать эту справку и выйти

Примеры:
  pnpm run test:1c-mock
  pnpm run test:1c-mock --base-url=http://127.0.0.1:3000 --api-key=secret
  pnpm run test:1c-mock --phone=+77011234567 --silent
`);
}

export interface OrchestrationReport {
  success: boolean;
  context: CashSessionContext;
  results: ScenarioResult[];
  totalDurationMs: number;
}

/**
 * Оркестратор всех 6 кассовых сценариев 1С ККМ.
 */
export async function runAllScenarios(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<OrchestrationReport> {
  const startTime = performance.now();
  const results: ScenarioResult[] = [];

  const scenarios = [
    {
      title: "Сценарий 1/6: Авторегистрация клиента (/lookup)",
      fn: () => runScenario1Lookup(client, context),
    },
    {
      title: "Сценарий 2/6: Расчет скидки до 50% и кешбэка 3% (/calculate)",
      fn: () => runScenario2Calculate(client, context),
    },
    {
      title: "Сценарий 3/6: Атомарная фиксация продажи с кешбэком (/commit)",
      fn: () => runScenario3Commit(client, context),
    },
    {
      title: "Сценарий 4/6: Проверка идемпотентности и защиты от дублей (повторный /commit)",
      fn: () => runScenario4IdempotentCommit(client, context),
    },
    {
      title: "Сценарий 5/6: Пропорциональный возврат чека с откатом бонусов (/refund)",
      fn: () => runScenario5Refund(client, context),
    },
    {
      title: "Сценарий 6/6: Закрытие смены Z-отчет и сверка скидок (/shifts/close)",
      fn: () => runScenario6ShiftClose(client, context),
    },
  ];

  for (const step of scenarios) {
    const result = await step.fn();
    results.push(result);

    // Если сценарий упал, останавливаем конвейер зависимых шагов
    if (result.status === "FAIL") {
      break;
    }
  }

  const totalDurationMs = performance.now() - startTime;
  const success = results.length === 6 && results.every((r) => r.status === "PASS");

  return {
    success,
    context,
    results,
    totalDurationMs,
  };
}

/**
 * Главная точка входа CLI.
 */
export async function main(argv = process.argv.slice(2)): Promise<number> {
  const args: CliArgs = parseCliArgs(argv);

  if (args.help) {
    printHelp();
    return 0;
  }

  const hasExplicitPhone = argv.some(
    (a) => a === "--phone" || a === "-p" || a.startsWith("--phone="),
  );
  const context = createInitialContext(hasExplicitPhone ? { phone: args.phone } : {});
  const client = new Mock1CClient({
    baseUrl: args.baseUrl,
    apiKey: args.apiKey,
    silent: args.silent,
  });

  console.log(BANNER);
  console.log(`📡 Подключение к шлюзу: ${args.baseUrl}`);
  console.log(`📱 Тестовый покупатель: ${context.phone}`);
  console.log(`🔑 Ключ авторизации:    ${args.apiKey.slice(0, 8)}***`);
  console.log("------------------------------------------------------------");

  console.log(`🧾 Сессия открыта: Чек #${context.receiptId}, Смена #${context.shiftNumber}`);
  console.log(
    `🛒 Товары медтехники: ${context.items.map((i) => `${i.name} (${(i as any).price ?? i.priceCents} ₸)`).join(", ")}`,
  );
  console.log(`💰 Сумма чека: ${context.totalAmountCents} ₸ (лимит скидки 50%: ${context.maxDiscountCents} ₸)\n`);

  const report = await runAllScenarios(client, context);

  console.log("\n=================== СВОДНЫЙ ОТЧЕТ 1С ККМ ===================");
  console.log(formatScenarioSummaryTable(report.results));
  console.log(`Общее время выполнения: ${report.totalDurationMs.toFixed(0)} мс\n`);

  if (report.success) {
    console.log("🎉 Все 6 кассовых сценариев 1С успешно пройдены!\n");
    return 0;
  }

  const failedStep = report.results.find((r) => r.status === "FAIL");
  console.error("❌ Тестирование кассы 1С прервано из-за ошибки сценария:");
  if (failedStep) {
    console.error(`   Шаг:     ${failedStep.name}`);
    console.error(`   Причина: ${failedStep.details}`);
    if (failedStep.error?.stack) {
      console.error(`   Стек:    ${failedStep.error.stack}`);
    }
  }
  console.error("\n💡 Подсказка: убедитесь, что сервер 'Бонусная Система 24' запущен на целевом URL.");
  console.error("   Запуск сервера: pnpm dev  |  Проверка: curl -I " + args.baseUrl + "/api/v1/health\n");

  return 1;
}

// Запуск процесса при прямом вызове из CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  // Graceful shutdown при SIGINT / SIGTERM
  const handleSignal = (sig: string) => {
    console.log(`\nПолучен сигнал ${sig}. Завершение работы эмулятора 1С...`);
    process.exit(130);
  };
  process.on("SIGINT", () => handleSignal("SIGINT"));
  process.on("SIGTERM", () => handleSignal("SIGTERM"));

  main().then((code) => {
    process.exit(code);
  });
}
