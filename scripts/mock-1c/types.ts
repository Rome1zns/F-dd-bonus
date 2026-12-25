/**
 * Типы и интерфейсы для эмулятора кассового контура 1С («Бонусная Система 24», центр медтехники «Домашний доктор»).
 */

/**
 * Опции конфигурации mock-клиента 1С.
 */
export interface Mock1COptions {
  /** Базовый URL сервера POS API (по умолчанию http://localhost:3000 или OFFERKIT_BASE_URL) */
  baseUrl?: string;
  /** Сервисный API-ключ кассы (передается в x-api-key или Bearer) */
  apiKey?: string;
  /** Таймаут запроса в миллисекундах (по регламенту кассы 1С — 2000 мс) */
  timeoutMs?: number;
  /** Флаг подавления подробного вывода в консоль */
  silent?: boolean;
  /** Автоматическое переключение на локальный in-process обработчик при недоступности внешнего сервера */
  useLocalHandlerFallback?: boolean;
  /** Пользовательская реализация fetch (для мок-тестов) */
  customFetch?: typeof fetch;
}

/**
 * Товарная позиция чека кассы 1С (цены указываются в тенге).
 */
export interface PosItem {
  /** Артикул / SKU товара (например, "OMR-C28P") */
  sku: string;
  /** Наименование медтехники или препарата */
  name: string;
  /** Розничная цена за 1 единицу в тенге (например, 25 000 ₸) */
  price: number;
  /** Количество единиц товара */
  quantity: number;
}

/**
 * Контекст кассовой сессии 1С (сохраняет состояние между сценариями чека).
 */
export interface CashSessionContext {
  /** Номер телефона покупателя (в формате +77XXXXXXXXX) */
  phone: string;
  /** Исходный неформатированный номер телефона (например, 87017770124) */
  rawPhone?: string;
  /** Идентификатор покупателя (UUID в БД лояльности) */
  customerId?: string;
  /** Идентификатор участника программы лояльности (UUID в таблице loyalty_member) */
  memberId?: string;
  /** Текущий баланс бонусов (в целых тенге, 1 бонус = 1 ₸) */
  balance: number;
  /** Стартовый баланс до начала сценариев */
  initialBalance?: number;
  /** Уникальный номер чека продажи (receiptId) */
  receiptId?: string;
  /** Уникальный номер чека возврата (refundReceiptId) */
  refundReceiptId?: string;
  /** Идентификатор последнего оформленного чека */
  lastReceiptId?: string;
  /** Номер текущей кассовой смены */
  shiftNumber?: number;
  /** Общая сумма чека (в тенге / единицах API) */
  totalAmountCents?: number;
  /** Максимально доступная сумма скидки (50% лимит) */
  maxDiscountCents?: number;
  /** Примененная бонусная скидка */
  appliedDiscountCents?: number;
  /** Сумма к доплате деньгами */
  payableAmountCents?: number;
  /** Прогнозируемый кешбэк (3% от доплаты деньгами) */
  projectedCashbackCents?: number;
  /** Товарные позиции корзины */
  items?: Array<PosItem>;
  /** ID созданного заказа в системе (order.id) */
  committedOrderId?: string;
  /** Баланс после проведения чека продажи */
  balanceAfterCommit?: number;
  /** Баланс после проведения чека возврата */
  balanceAfterRefund?: number;
  /** ID записи сверки смены */
  reconciliationId?: string;
  /** Время открытия смены (ISO 8601) */
  openedAt?: string;
  /** Время закрытия смены (ISO 8601) */
  closedAt?: string;
  /** Общая сумма, фактически уплаченная деньгами в рамках сессии (в тенге) */
  totalPaid: number;
  /** Общая сумма примененной бонусной скидки в рамках сессии (в тенге) */
  discountApplied: number;
  /** Дополнительные метаданные кассовой сессии */
  metadata?: Record<string, unknown>;
}

/**
 * Результат выполнения сценария кассового автотеста.
 */
export interface ScenarioResult {
  /** Порядковый номер шага (1-6) */
  id?: number;
  /** Название сценария на русском языке */
  name: string;
  /** Статус завершения шага: PASS или FAIL */
  status?: "PASS" | "FAIL";
  /** Признак успешного завершения всех проверок сценария */
  success: boolean;
  /** Время выполнения сценария в миллисекундах */
  durationMs: number;
  /** Подробное текстовое описание результата и проверенных инвариантов */
  details: string;
  /** Возвращенные данные сценария */
  data?: unknown;
  /** Описание ошибки, если сценарий завершился сбоем */
  error?: string | Error;
}

/**
 * Аргументы командной строки раннера 1С.
 */
export interface CliArgs {
  baseUrl: string;
  apiKey: string;
  phone: string;
  silent: boolean;
  help: boolean;
}

/**
 * Полезная нагрузка для расчета чека (calculate).
 */
export interface CalculatePayload {
  phone: string;
  items: Array<PosItem>;
  useBonus?: number;
  receiptId?: string;
}

/**
 * Полезная нагрузка для фиксации/проведения чека (commit).
 */
export interface CommitPayload {
  receiptId: string;
  phone: string;
  items: Array<PosItem>;
  discountBonus: number;
  finalAmount: number;
  shiftId?: string;
  shiftNumber?: number;
  cashierNote?: string;
}

/**
 * Полезная нагрузка для возврата чека (refund).
 */
export interface RefundPayload {
  originalReceiptId: string;
  refundReceiptId: string;
  items?: Array<PosItem>;
  refundAmount?: number;
  reason?: string;
}

/**
 * Полезная нагрузка для закрытия кассовой смены (closeShift).
 */
export interface CloseShiftPayload {
  shiftId?: string;
  shiftNumber: number;
  cashierId?: string;
  openedAt?: string;
  closedAt?: string;
  totalRevenue?: number;
  totalBonusDiscount?: number;
  receiptCount?: number;
  oneCDiscountCents?: number;
  oneCTotalSalesCents?: number;
  oneCReceiptsCount?: number;
  cashierNote?: string;
}

/**
 * Номенклатурная позиция для синхронизации каталога из 1С в Бонус24.
 */
export interface PosProductItem {
  sku: string;
  name: string;
  brand?: string;
  category?: string;
  price: number;
  stockQuantity?: number;
}

/**
 * Ответ API при поиске/авторегистрации покупателя (/pos/customers/lookup).
 */
export interface LookupResponse {
  customer: {
    id: string;
    phone: string;
    name: string | null;
    isNew: boolean;
  };
  loyalty: {
    memberId: string;
    balance: number;
    lifetimePoints: number;
    isFrozen: boolean;
  };
  balanceTenge: number;
}

/**
 * Ответ API при предварительном расчете чека (/pos/orders/calculate).
 */
export interface CalculateResponse {
  customer: {
    id: string;
    phone: string;
    name: string | null;
  };
  loyalty: {
    memberId: string;
    balance: number;
    isFrozen: boolean;
  };
  order: {
    totalAmountCents: number;
    maxDiscountCents: number;
    appliedDiscountCents: number;
    payableAmountCents: number;
    projectedCashbackCents: number;
    cashbackRate: number;
  };
  totalAmountTenge: number;
  maxDiscountTenge: number;
  appliedDiscountTenge: number;
  payableAmountTenge: number;
  projectedCashbackTenge: number;
}

/**
 * Ответ API при фиксации чека (/pos/orders/commit).
 */
export interface CommitResponse {
  receiptId: string;
  orderId: string;
  customer: {
    id: string;
    phone: string;
    name: string | null;
  };
  loyalty: {
    memberId: string;
    balanceBefore: number;
    balanceAfter: number;
    pointsDebited: number;
    pointsEarned: number;
  };
  order: {
    totalAmountCents: number;
    discountCents: number;
    payableAmountCents: number;
    cashbackRate: number;
  };
  committedAt: string | Date;
  balanceAfterTenge: number;
  pointsDebitedTenge: number;
  pointsEarnedTenge: number;
}

/**
 * Ответ API при оформлении возврата (/pos/orders/refund).
 */
export interface RefundResponse {
  refundReceiptId: string;
  orderId: string;
  receiptId: string;
  customer: {
    id: string;
    phone: string;
    name: string | null;
  };
  loyalty: {
    memberId: string;
    balanceBefore: number;
    balanceAfter: number;
    pointsRestored: number;
    pointsRevoked: number;
  };
  refund: {
    returnAmountCents: number;
    refundCashAmountCents: number;
    isFullRefund: boolean;
    remainingOrderAmountCents: number;
  };
  refundedAt: string | Date;
  pointsRestoredTenge: number;
  pointsRevokedTenge: number;
}

/**
 * Ответ API при закрытии смены и сверке итогов (/pos/shifts/close).
 */
export interface ShiftCloseResponse {
  reconciliationId: string;
  shiftNumber: number;
  openedAt: string | Date;
  closedAt: string | Date;
  status: "MATCHED" | "DISCREPANCY";
  summary: {
    totalSalesCents: number;
    totalDiscountPointsCents: number;
    totalEarnedPointsCents: number;
    receiptsCount: number;
    oneCDiscountCents: number;
    discountDiscrepancyCents: number;
  };
  message: string;
  closedAtFormatted: string;
  data?: unknown;
  durationMs?: number;
}

/**
 * Ответ API при синхронизации номенклатурного справочника (/pos/catalog/sync).
 */
export interface CatalogSyncResponse {
  processedCount: number;
  createdCount: number;
  updatedCount: number;
  items: Array<{
    id: string;
    sku: string;
    name: string;
    brand: string | null;
    priceCents: number;
    stockQuantity: number;
    category: string | null;
  }>;
  syncedAt: string | Date;
}

// -----------------------------------------------------------------------------------------
// Вспомогательные функции лояльности и кассового контура
// -----------------------------------------------------------------------------------------

/**
 * Точный расчет 3% кешбэка от суммы оплаты деньгами с математическим округлением до целого тенге.
 */
export function calculateCashback3Percent(amount: number): number {
  if (!amount || amount <= 0) return 0;
  return Math.round(amount * 0.03);
}

/**
 * Создание начального контекста кассовой сессии с товарами медтехники «Домашний доктор».
 */
export function createInitialContext(
  overrides: Partial<CashSessionContext> = {},
): CashSessionContext {
  const timestamp = Date.now();
  const rawPhone =
    overrides.rawPhone ??
    (overrides.phone
      ? overrides.phone
      : `8701${Math.floor(1000000 + (timestamp % 9000000))}`);
  const normalizedPhone =
    overrides.phone ??
    (rawPhone.startsWith("8") ? `+7${rawPhone.slice(1)}` : rawPhone);

  const shiftNumber = overrides.shiftNumber ?? 1;
  const receiptId = overrides.receiptId ?? `1C-ЧЕК-${shiftNumber}-${timestamp}`;
  const refundReceiptId =
    overrides.refundReceiptId ?? `1C-ВОЗВРАТ-${shiftNumber}-${timestamp}`;

  // Стандартная кассовая корзина медтехники «Домашний доктор»:
  // 1. Тонометр автоматический Omron M2 Basic (28 900 ₸)
  // 2. Ингалятор компрессорный Microlife NEB 200 (18 500 ₸)
  const defaultItems: PosItem[] = [
    {
      sku: "OMR-M2-BASIC",
      name: "Тонометр автоматический Omron M2 Basic",
      price: 28900,
      quantity: 1,
    },
    {
      sku: "ML-NEB-200",
      name: "Ингалятор компрессорный Microlife NEB 200",
      price: 18500,
      quantity: 1,
    },
  ];

  const items = overrides.items ?? defaultItems;
  const totalAmountCents = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );

  // Лимит 50% скидки
  const maxDiscountCents = Math.floor(totalAmountCents * 0.5);
  const appliedDiscountCents = overrides.appliedDiscountCents ?? 0;
  const payableAmountCents = totalAmountCents - appliedDiscountCents;
  const projectedCashbackCents = calculateCashback3Percent(payableAmountCents);

  return {
    phone: normalizedPhone,
    rawPhone,
    customerId: overrides.customerId,
    memberId: overrides.memberId,
    balance: overrides.balance ?? 0,
    initialBalance: overrides.initialBalance ?? 0,
    receiptId,
    refundReceiptId,
    lastReceiptId: receiptId,
    shiftNumber,
    items,
    totalAmountCents,
    maxDiscountCents,
    appliedDiscountCents,
    payableAmountCents,
    projectedCashbackCents,
    totalPaid: overrides.totalPaid ?? 0,
    discountApplied: overrides.discountApplied ?? 0,
    metadata: overrides.metadata ?? {},
    ...overrides,
  };
}

/**
 * Парсер аргументов командной строки CLI-раннера.
 */
export function parseCliArgs(argv: string[]): CliArgs {
  const result: CliArgs = {
    baseUrl: process.env["OFFERKIT_BASE_URL"] ?? "http://localhost:3000",
    apiKey: process.env["OFFERKIT_API_KEY"] ?? "b24_pos_secret_live_kazakhstan_2026",
    phone: "87017770124",
    silent: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";

    if (arg === "-h" || arg === "--help") {
      result.help = true;
    } else if (arg === "-s" || arg === "--silent") {
      result.silent = true;
    } else if (arg.startsWith("--base-url=")) {
      result.baseUrl = arg.split("=")[1] ?? result.baseUrl;
    } else if (arg === "--base-url" || arg === "-u") {
      const next = argv[++i];
      if (next) result.baseUrl = next;
    } else if (arg.startsWith("--api-key=")) {
      result.apiKey = arg.split("=")[1] ?? result.apiKey;
    } else if (arg === "--api-key" || arg === "-k") {
      const next = argv[++i];
      if (next) result.apiKey = next;
    } else if (arg.startsWith("--phone=")) {
      result.phone = arg.split("=")[1] ?? result.phone;
    } else if (arg === "--phone" || arg === "-p") {
      const next = argv[++i];
      if (next) result.phone = next;
    }
  }

  return result;
}

/**
 * Форматирование результатов прогона сценариев в виде таблицы ASCII.
 */
export function formatScenarioSummaryTable(results: ScenarioResult[]): string {
  const lines: string[] = [];
  lines.push("┌────┬─────────────────────────────────────────────────────────────┬──────────┬──────────┐");
  lines.push("│  # │ Название кассового сценария 1С                              │  Статус  │   Время  │");
  lines.push("├────┼─────────────────────────────────────────────────────────────┼──────────┼──────────┤");

  results.forEach((r, idx) => {
    const num = String(r.id ?? idx + 1).padEnd(2, " ");
    const name = r.name.padEnd(59, " ").slice(0, 59);
    const isPass = r.status === "PASS" || r.success === true;
    const statusText = isPass ? "PASS ✅ " : "FAIL ❌ ";
    const timeText = `${Math.round(r.durationMs)} мс`.padStart(8, " ");

    lines.push(`│ ${num} │ ${name} │ ${statusText} │ ${timeText} │`);
  });

  lines.push("└────┴─────────────────────────────────────────────────────────────┴──────────┴──────────┘");
  return lines.join("\n");
}
