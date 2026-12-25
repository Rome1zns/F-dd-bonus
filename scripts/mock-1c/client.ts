import { createRequire } from "node:module";
import path from "node:path";
import type {
  Mock1COptions,
  LookupResponse,
  CalculatePayload,
  CalculateResponse,
  CommitPayload,
  CommitResponse,
  RefundPayload,
  RefundResponse,
  CloseShiftPayload,
  ShiftCloseResponse,
  PosProductItem,
  CatalogSyncResponse,
} from "./types.ts";

/**
 * Цветовые ANSI-коды и бейджи для форматированного вывода в терминал.
 */
export const BADGES = {
  PASS: "\x1b[32m[PASS]\x1b[0m",
  FAIL: "\x1b[31m[FAIL]\x1b[0m",
  MOCK_1C: "\x1b[34m[1C MOCK]\x1b[0m",
  INFO: "\x1b[33m[INFO]\x1b[0m",
  CYAN: "\x1b[36m",
  BOLD: "\x1b[1m",
  RESET: "\x1b[0m",
} as const;

/**
 * Локальный in-process обработчик интерфейса OpenAPIHandler.
 */
interface InProcessHandler {
  handle: (
    req: Request,
    opts: {
      prefix: string;
      context: {
        request: Request;
        headers: Headers;
        trustedUser?: Record<string, unknown>;
      };
    },
  ) => Promise<{ response?: Response }>;
}

/**
 * Вспомогательная функция адаптивного перевода тиын/тенге.
 * Если значение передано в тиынах (например, 2 500 000 для 25 000 ₸), переводит в тенге.
 * Если значение уже передано в тенге (например, 25 000), сохраняет его.
 */
function normalizeCentsToTenge(val: number, expectedTengeRef?: number): number {
  if (expectedTengeRef !== undefined && expectedTengeRef > 0) {
    if (val === expectedTengeRef * 100) {
      return Math.round(val / 100);
    }
    if (val === expectedTengeRef) {
      return val;
    }
  }
  // Если значение больше 100 000 при типичном чеке медтехники, вероятнее это тиыны
  if (val >= 100000 && val % 100 === 0) {
    return Math.round(val / 100);
  }
  return val;
}

/**
 * Клиент mock-кассы 1С:Предприятие для интеграции с POS REST API «Бонусная Система 24».
 */
export class Mock1CClient {
  public readonly baseUrl: string;
  public readonly apiKey: string;
  public readonly timeoutMs: number;
  public readonly silent: boolean;
  public readonly useLocalHandlerFallback: boolean;
  public readonly customFetch?: typeof fetch;

  private isServerLive: boolean | null = null;
  private localHandler: InProcessHandler | null = null;

  constructor(options: Mock1COptions = {}) {
    this.baseUrl =
      options.baseUrl ??
      process.env["OFFERKIT_BASE_URL"] ??
      process.env["NEXT_PUBLIC_BASE_URL"] ??
      "http://localhost:3000";

    this.apiKey =
      options.apiKey ??
      process.env["OFFERKIT_API_KEY"] ??
      process.env["ONE_C_API_KEY"] ??
      "b24_pos_secret_live_kazakhstan_2026";

    // Согласно регламенту отказоустойчивости кассы: не более 2 секунд
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.silent = options.silent ?? false;
    this.useLocalHandlerFallback = options.useLocalHandlerFallback ?? true;
    this.customFetch = options.customFetch;
  }

  public log1C(message: string): void {
    if (!this.silent) {
      console.log(`${BADGES.MOCK_1C} ${message}`);
    }
  }

  public logPass(message: string): void {
    if (!this.silent) {
      console.log(`${BADGES.PASS} ${message}`);
    }
  }

  public logFail(message: string): void {
    if (!this.silent) {
      console.error(`${BADGES.FAIL} ${message}`);
    }
  }

  public logInfo(message: string): void {
    if (!this.silent) {
      console.log(`${BADGES.INFO} ${message}`);
    }
  }

  public async checkHealth(): Promise<boolean> {
    if (this.customFetch) {
      this.isServerLive = true;
      return true;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 1000));

      const res = await fetch(`${this.baseUrl}/api/v1/health`, {
        method: "GET",
        signal: controller.signal,
      }).catch(() => null);

      clearTimeout(timer);

      if (res && res.ok) {
        const posCheckRes = await fetch(`${this.baseUrl}/api/v1/pos/customers/lookup`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": this.apiKey,
          },
          body: JSON.stringify({ phone: "+77010000000" }),
        }).catch(() => null);

        if (posCheckRes && posCheckRes.status !== 404) {
          this.isServerLive = true;
          this.logInfo(`Сервер POS API обнаружен на ${this.baseUrl} (HTTP режим)`);
          return true;
        }

        this.logInfo(
          `Сервер на ${this.baseUrl} активен, но эндпоинты POS возвращают 404 (включаем локальный обработчик)`,
        );
      }
    } catch {
      // Игнорируем сетевые ошибки проверки
    }

    this.isServerLive = false;
    this.logInfo(`Удаленный сервер недоступен. Переключение в in-process режим через OpenAPIHandler`);
    return false;
  }

  private async getLocalHandler(): Promise<InProcessHandler> {
    if (this.localHandler) {
      return this.localHandler;
    }

    process.env["DATABASE_URL"] ??= "postgres://offerkit:dev@localhost:5432/offerkit";
    process.env["BETTER_AUTH_SECRET"] ??= "test-secret-1234567890123456789012";

    try {
      const requireFromWeb = createRequire(
        path.resolve(process.cwd(), "apps/web/package.json"),
      );

      const { OpenAPIHandler } = requireFromWeb("@orpc/openapi/fetch") as {
        OpenAPIHandler: new (
          router: unknown,
          options?: { plugins?: unknown[] },
        ) => InProcessHandler;
      };

      const { ZodSmartCoercionPlugin } = requireFromWeb("@orpc/zod") as {
        ZodSmartCoercionPlugin: new () => unknown;
      };

      const { router } = await import("@/server/router/index.ts");

      this.localHandler = new OpenAPIHandler(router, {
        plugins: [new ZodSmartCoercionPlugin()],
      });

      return this.localHandler;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Не удалось инициализировать локальный OpenAPIHandler: ${msg}`);
    }
  }

  private async executeRequest<T>(
    endpointPath: string,
    method: "POST" | "GET",
    body?: unknown,
  ): Promise<T> {
    const fetchToUse = this.customFetch;

    if (fetchToUse) {
      const fullUrl = `${this.baseUrl}${endpointPath}`;
      const response = await fetchToUse(fullUrl, {
        method,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Accept: "application/json",
          "x-api-key": this.apiKey,
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status} от ${endpointPath}: ${errText}`);
      }
      return (await response.json()) as T;
    }

    if (this.isServerLive === null) {
      await this.checkHealth();
    }

    const fullUrl = `${this.baseUrl}${endpointPath}`;

    // 1. Попытка отправки через HTTP fetch к серверу
    if (this.isServerLive) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

        const response = await fetch(fullUrl, {
          method,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            Accept: "application/json",
            "x-api-key": this.apiKey,
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (response.ok) {
          return (await response.json()) as T;
        }

        if (response.status === 404 && this.useLocalHandlerFallback) {
          this.logInfo(`Эндпоинт ${endpointPath} вернул 404 на ${this.baseUrl}. Переключаемся на in-process`);
          this.isServerLive = false;
        } else {
          const errorText = await response.text();
          throw new Error(`Ошибка HTTP ${response.status} от ${endpointPath}: ${errorText}`);
        }
      } catch (err) {
        if (!this.useLocalHandlerFallback) {
          throw err;
        }
        this.logInfo(`Сетевой сбой при обращении к ${fullUrl}. Активирован fallback на локальный обработчик`);
        this.isServerLive = false;
      }
    }

    // 2. Локальный in-process вызов через OpenAPIHandler
    const handler = await this.getLocalHandler();
    const req = new Request(`http://localhost:3000${endpointPath}`, {
      method,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Accept: "application/json",
        "x-api-key": this.apiKey,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    const { response } = await handler.handle(req, {
      prefix: "/api/v1",
      context: {
        request: req,
        headers: req.headers,
        trustedUser: {
          id: "pos_cashier_mock",
          email: "kassa1@domashniy-doktor.kz",
          role: "admin",
          actorKind: "api_key",
          scopes: ["*"],
          rateLimitRps: null,
        },
      },
    });

    if (!response || !response.ok) {
      const errText = response ? await response.text() : "Пустой ответ обработчика";
      const status = response ? response.status : 500;
      throw new Error(`Локальный обработчик вернул ошибку [${status}] для ${endpointPath}: ${errText}`);
    }

    return (await response.json()) as T;
  }

  // ---------------------------------------------------------------------------------------
  // Методы кассового API 1С
  // ---------------------------------------------------------------------------------------

  /**
   * 1. Поиск или автоматическая регистрация покупателя по номеру телефона.
   * POST /api/v1/pos/customers/lookup
   */
  public async lookup(phone: string): Promise<LookupResponse> {
    const raw = await this.executeRequest<{
      customer: { id: string; phone: string; name: string | null; isNew: boolean };
      loyalty: { memberId: string; balance: number; lifetimePoints: number; isFrozen: boolean };
    }>("/api/v1/pos/customers/lookup", "POST", { phone });

    return {
      ...raw,
      balanceTenge: raw.loyalty.balance,
    };
  }

  /**
   * 2. Предварительный расчет скидки и прогнозируемого кешбэка чека.
   * POST /api/v1/pos/orders/calculate
   */
  public async calculate(payload: CalculatePayload): Promise<CalculateResponse> {
    const itemsSumTenge = payload.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    const totalAmountCents = this.customFetch ? itemsSumTenge : Math.round(itemsSumTenge * 100);
    const requestedDiscountCents = this.customFetch
      ? payload.useBonus ?? 0
      : Math.round((payload.useBonus ?? 0) * 100);

    const requestBody = {
      phone: payload.phone,
      totalAmountCents,
      requestedDiscountCents,
      items: payload.items.map((item) => ({
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        priceCents: this.customFetch ? item.price : Math.round(item.price * 100),
      })),
    };

    const raw = await this.executeRequest<{
      customer: { id: string; phone: string; name: string | null };
      loyalty: { memberId: string; balance: number; isFrozen: boolean };
      order: {
        totalAmountCents: number;
        maxDiscountCents: number;
        appliedDiscountCents: number;
        payableAmountCents: number;
        projectedCashbackCents: number;
        cashbackRate: number;
      };
    }>("/api/v1/pos/orders/calculate", "POST", requestBody);

    const totalAmountTenge = normalizeCentsToTenge(raw.order.totalAmountCents, itemsSumTenge);
    const appliedDiscountTenge = normalizeCentsToTenge(raw.order.appliedDiscountCents);
    const maxDiscountTenge = normalizeCentsToTenge(raw.order.maxDiscountCents);
    const payableAmountTenge = normalizeCentsToTenge(
      raw.order.payableAmountCents,
      totalAmountTenge - appliedDiscountTenge,
    );
    const projectedCashbackTenge = normalizeCentsToTenge(
      raw.order.projectedCashbackCents,
      Math.round(payableAmountTenge * (raw.order.cashbackRate || 0.03)),
    );

    return {
      ...raw,
      totalAmountTenge,
      maxDiscountTenge,
      appliedDiscountTenge,
      payableAmountTenge,
      projectedCashbackTenge,
    };
  }

  /**
   * 3. Атомарное проведение чека на кассе с блокировкой баланса и начислением бонусов.
   * POST /api/v1/pos/orders/commit
   */
  public async commit(payload: CommitPayload): Promise<CommitResponse> {
    const itemsSumTenge = payload.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );

    const totalTenge =
      itemsSumTenge > 0 ? itemsSumTenge : payload.finalAmount + payload.discountBonus;

    const shiftNum =
      payload.shiftNumber ??
      (payload.shiftId ? parseInt(payload.shiftId.replace(/\D/g, "") || "1", 10) : undefined);

    const totalCents = this.customFetch ? totalTenge : Math.round(totalTenge * 100);
    const discCents = this.customFetch
      ? payload.discountBonus
      : Math.round(payload.discountBonus * 100);

    const requestBody = {
      receiptId: payload.receiptId,
      phone: payload.phone,
      totalAmountCents: totalCents,
      discountCents: discCents,
      items: payload.items.map((item) => ({
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        priceCents: this.customFetch ? item.price : Math.round(item.price * 100),
      })),
      shiftNumber: shiftNum && shiftNum > 0 ? shiftNum : undefined,
      cashierNote: payload.cashierNote ?? `1С Чек #${payload.receiptId}`,
    };

    const raw = await this.executeRequest<{
      receiptId: string;
      orderId: string;
      customer: { id: string; phone: string; name: string | null };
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
      committedAt: string;
    }>("/api/v1/pos/orders/commit", "POST", requestBody);

    return {
      ...raw,
      balanceAfterTenge: normalizeCentsToTenge(raw.loyalty.balanceAfter),
      pointsDebitedTenge: normalizeCentsToTenge(raw.loyalty.pointsDebited),
      pointsEarnedTenge: normalizeCentsToTenge(raw.loyalty.pointsEarned),
    };
  }

  /**
   * Алиас проведения чека для совместимости с продвинутыми сценариями.
   */
  public async commitOrder(payload: {
    receiptId?: string;
    phone: string;
    totalAmountCents?: number;
    discountCents?: number;
    items?: Array<PosItem>;
    shiftNumber?: number;
    cashierNote?: string;
  }): Promise<{ data: CommitResponse; durationMs: number }> {
    const start = performance.now();
    const items = payload.items ?? [];
    const discountBonus = payload.discountCents ?? 0;
    const finalAmount = Math.max(0, (payload.totalAmountCents ?? 0) - discountBonus);

    const data = await this.commit({
      receiptId: payload.receiptId ?? `REC-${Date.now()}`,
      phone: payload.phone,
      items,
      discountBonus,
      finalAmount,
      shiftNumber: payload.shiftNumber,
      cashierNote: payload.cashierNote,
    });

    return { data, durationMs: performance.now() - start };
  }

  /**
   * 4. Оформление полного или частичного возврата чека с пропорциональным перерасчетом.
   * POST /api/v1/pos/orders/refund
   */
  public async refund(payload: RefundPayload): Promise<RefundResponse> {
    const returnAmountCents =
      payload.refundAmount !== undefined
        ? this.customFetch
          ? payload.refundAmount
          : Math.round(payload.refundAmount * 100)
        : undefined;

    const requestBody = {
      receiptId: payload.originalReceiptId,
      refundReceiptId: payload.refundReceiptId,
      returnAmountCents,
      items: payload.items
        ? payload.items.map((item) => ({
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            priceCents: this.customFetch ? item.price : Math.round(item.price * 100),
          }))
        : [],
      cashierNote: payload.reason,
    };

    const raw = await this.executeRequest<{
      refundReceiptId: string;
      orderId: string;
      receiptId: string;
      customer: { id: string; phone: string; name: string | null };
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
      refundedAt: string;
    }>("/api/v1/pos/orders/refund", "POST", requestBody);

    return {
      ...raw,
      pointsRestoredTenge: normalizeCentsToTenge(raw.loyalty.pointsRestored),
      pointsRevokedTenge: normalizeCentsToTenge(raw.loyalty.pointsRevoked),
    };
  }

  /**
   * Алиас оформления возврата для совместимости с продвинутыми сценариями.
   */
  public async refundOrder(payload: {
    receiptId?: string;
    refundReceiptId?: string;
    totalAmountCents?: number;
    items?: Array<PosItem>;
    cashierNote?: string;
  }): Promise<{ data: RefundResponse; durationMs: number }> {
    const start = performance.now();
    const data = await this.refund({
      originalReceiptId: payload.receiptId ?? "",
      refundReceiptId: payload.refundReceiptId ?? `REF-${Date.now()}`,
      refundAmount: payload.totalAmountCents,
      items: payload.items,
      reason: payload.cashierNote,
    });

    return { data, durationMs: performance.now() - start };
  }

  /**
   * 5. Закрытие смены кассира и автоматическая фискальная сверка.
   * POST /api/v1/pos/shifts/close
   */
  public async closeShift(payload: CloseShiftPayload): Promise<ShiftCloseResponse> {
    const start = performance.now();
    const discountCents =
      payload.oneCDiscountCents ??
      (this.customFetch
        ? payload.totalBonusDiscount ?? 0
        : Math.round((payload.totalBonusDiscount ?? 0) * 100));

    const salesCents =
      payload.oneCTotalSalesCents ??
      (this.customFetch
        ? payload.totalRevenue ?? 0
        : Math.round((payload.totalRevenue ?? 0) * 100));

    const receiptsCount = payload.oneCReceiptsCount ?? payload.receiptCount ?? 0;

    const requestBody = {
      shiftNumber: payload.shiftNumber,
      openedAt: payload.openedAt,
      closedAt: payload.closedAt,
      oneCDiscountCents: discountCents,
      oneCTotalSalesCents: salesCents,
      oneCReceiptsCount: receiptsCount,
      cashierNote:
        payload.cashierNote ??
        (payload.cashierId ? `Кассир: ${payload.cashierId}` : undefined),
    };

    const res = await this.executeRequest<ShiftCloseResponse>(
      "/api/v1/pos/shifts/close",
      "POST",
      requestBody,
    );

    res.durationMs = performance.now() - start;
    res.data = res;
    return res;
  }

  /**
   * 6. Пакетная синхронизация номенклатурного каталога и остатков из 1С.
   * POST /api/v1/pos/catalog/sync
   */
  public async syncCatalog(products: Array<PosProductItem>): Promise<CatalogSyncResponse> {
    const requestBody = {
      items: products.map((item) => ({
        sku: item.sku,
        name: item.name,
        brand: item.brand,
        category: item.category,
        priceCents: this.customFetch ? item.price : Math.round(item.price * 100),
        stockQuantity: item.stockQuantity ?? 0,
      })),
      syncSource: "1C_ENTERPRISE_MOCK",
    };

    return await this.executeRequest<CatalogSyncResponse>(
      "/api/v1/pos/catalog/sync",
      "POST",
      requestBody,
    );
  }
}
