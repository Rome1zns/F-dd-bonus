import pino from "pino";
import { normalizeKzPhone } from "../phone/kz-normalize.ts";
import type {
  BaileysClientOptions,
  BaileysHealthResult,
  SendWhatsAppResult,
} from "./types.ts";

const log = pino({ name: "whatsapp-baileys" });

/**
 * Вспомогательная пауза между повторными попытками.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * HTTP REST-клиент к WhatsApp-боту аптеки и центра медтехники «Домашний доктор»
 * на базе библиотеки @whiskeysockets/baileys («Бонусная Система 24»).
 *
 * Особенности:
 * - Автонормализация казахстанских телефонных номеров через normalizeKzPhone (+77...).
 * - Жесткий таймаут 3000 мс через AbortController для предотвращения зависания кассы.
 * - Повторные попытки при сетевых сбоях и ошибках сервера 5xx.
 * - Поддержка основного эндпоинта /admin/send и резервного /api/send-message.
 * - Гарантия отсутствия неперехваченных исключений: сбой WhatsApp НИКОГДА не срывает
 *   кассовую транзакцию или печать фискального чека.
 */
export class BaileysClient {
  readonly botUrl: string;
  readonly apiKey: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: BaileysClientOptions = {}) {
    const envBotUrl =
      typeof process !== "undefined" ? process.env?.["BAILEYS_BOT_URL"] : undefined;
    const defaultBotUrl = "http://home_doctor_bot_app:3000";
    const rawUrl = options.botUrl || envBotUrl || defaultBotUrl;
    this.botUrl = rawUrl.replace(/\/+$/, "");

    const envApiKey =
      typeof process !== "undefined" ? process.env?.["BAILEYS_API_KEY"] : undefined;
    this.apiKey =
      options.apiKey ||
      envApiKey ||
      // Ключ не хранится в коде: без BAILEYS_API_KEY бот ответит 401, касса работает штатно.
      "";

    this.timeoutMs = options.timeoutMs ?? 3000;
    this.maxRetries = options.maxRetries ?? 2;
    this.fetchFn = options.customFetch ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * Отправляет текстовое сообщение на указанный номер WhatsApp.
   *
   * @param phone - Номер телефона клиента в любом казахстанском формате.
   * @param text - Текст сообщения (чек, баланс бонусов, детали операции).
   * @returns Результат отправки SendWhatsAppResult (никогда не выбрасывает исключение).
   */
  async sendText(phone: string, text: string): Promise<SendWhatsAppResult> {
    const startTime = Date.now();

    // 1. Автонормализация казахстанского номера телефона
    let normalizedPhone: string;
    try {
      normalizedPhone = normalizeKzPhone(phone);
    } catch (err) {
      const durationMs = Date.now() - startTime;
      const errorMsg =
        err instanceof Error
          ? err.message
          : `Некорректный номер телефона: ${String(err)}`;

      log.warn(
        { phone, error: errorMsg },
        "[WhatsApp/Baileys] Номер телефона не прошел нормализацию РК",
      );

      return {
        success: false,
        sentTo: phone,
        text,
        durationMs,
        error: errorMsg,
      };
    }

    // 2. Валидация текста сообщения
    const trimmedText = typeof text === "string" ? text.trim() : "";
    if (!trimmedText) {
      const durationMs = Date.now() - startTime;
      log.warn(
        { phone: normalizedPhone },
        "[WhatsApp/Baileys] Попытка отправить пустое текстовое сообщение",
      );

      return {
        success: false,
        sentTo: normalizedPhone,
        text,
        durationMs,
        error: "Текст сообщения не может быть пустым",
      };
    }

    // 3. Подготовка HTTP-запроса
    const primaryUrl = `${this.botUrl}/admin/send`;
    const fallbackUrl = `${this.botUrl}/api/send-message`;
    const payload = JSON.stringify({
      to: normalizedPhone,
      text: trimmedText,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-admin-key": this.apiKey,
      Authorization: `Bearer ${this.apiKey}`,
    };

    let lastError = "Неизвестная ошибка отправки";
    let lastStatusCode: number | undefined;

    // 4. Цикл попыток отправки с обработкой таймаутов и ретраев
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        controller.abort();
      }, this.timeoutMs);

      try {
        let response = await this.fetchFn(primaryUrl, {
          method: "POST",
          headers,
          body: payload,
          signal: controller.signal,
        });

        // Если основной роут /admin/send вернул 404, переключаемся на резервный /api/send-message
        if (response.status === 404) {
          log.info(
            { primaryUrl, fallbackUrl },
            "[WhatsApp/Baileys] Основной эндпоинт вернул 404, переключаемся на фоллбэк /api/send-message",
          );

          response = await this.fetchFn(fallbackUrl, {
            method: "POST",
            headers,
            body: payload,
            signal: controller.signal,
          });
        }

        lastStatusCode = response.status;

        if (response.ok) {
          const durationMs = Date.now() - startTime;
          log.info(
            {
              to: normalizedPhone,
              durationMs,
              attempt,
              statusCode: response.status,
            },
            "[WhatsApp/Baileys] Сообщение успешно доставлено в бот",
          );

          return {
            success: true,
            sentTo: normalizedPhone,
            text: trimmedText,
            durationMs,
            statusCode: response.status,
          };
        }

        // Обработка неудачного HTTP-ответа
        let responseBody = "";
        try {
          responseBody = await response.text();
        } catch {
          // Игнорируем ошибки чтения тела ответа
        }

        lastError = `Сервер Baileys вернул HTTP ${response.status}: ${responseBody || response.statusText}`;

        // При ошибках 5xx выполняем повтор, если попытки не исчерпаны
        if (response.status >= 500 && attempt < this.maxRetries) {
          log.warn(
            {
              attempt,
              maxRetries: this.maxRetries,
              status: response.status,
              error: lastError,
            },
            "[WhatsApp/Baileys] Ошибка 5xx на сервере бота, повтор запроса...",
          );
          await delay(150 * (attempt + 1));
          continue;
        }

        // При 4xx (кроме 404, обработанного выше) повтор бессмысленен
        break;
      } catch (err) {
        const isAbort =
          (err instanceof Error && err.name === "AbortError") ||
          (err instanceof DOMException && err.name === "AbortError") ||
          (typeof err === "object" &&
            err !== null &&
            "name" in err &&
            (err as { name?: string }).name === "AbortError");

        lastError = isAbort
          ? `Превышен таймаут отправки WhatsApp (${this.timeoutMs} мс)`
          : `Сетевой сбой при отправке WhatsApp: ${err instanceof Error ? err.message : String(err)}`;

        if (attempt < this.maxRetries) {
          log.warn(
            { attempt, maxRetries: this.maxRetries, error: lastError },
            "[WhatsApp/Baileys] Сбой сети или таймаут, повтор запроса...",
          );
          await delay(150 * (attempt + 1));
          continue;
        }

        break;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    const durationMs = Date.now() - startTime;
    log.error(
      {
        to: normalizedPhone,
        durationMs,
        statusCode: lastStatusCode,
        error: lastError,
      },
      "[WhatsApp/Baileys] Не удалось отправить сообщение в WhatsApp (кассовая операция продолжается)",
    );

    return {
      success: false,
      sentTo: normalizedPhone,
      text: trimmedText,
      durationMs,
      error: lastError,
      statusCode: lastStatusCode,
    };
  }

  /**
   * Проверяет состояние и доступность микросервиса WhatsApp-бота (Health Check).
   *
   * @returns BaileysHealthResult со статусом 'ok' или 'error' (никогда не выбрасывает исключение).
   */
  async checkHealth(): Promise<BaileysHealthResult> {
    const healthUrl = `${this.botUrl}/health`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(healthUrl, {
        method: "GET",
        headers: {
          "x-admin-key": this.apiKey,
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          status: "error",
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      let data: Record<string, unknown> | undefined;
      try {
        data = (await response.json()) as Record<string, unknown>;
      } catch {
        // Если бот возвращает текстовый "ok" или пустое тело
      }

      return {
        status: "ok",
        channel:
          typeof data?.channel === "string" ? data.channel : "whatsapp",
        env:
          typeof data?.env === "string"
            ? data.env
            : typeof process !== "undefined"
              ? process.env?.NODE_ENV
              : undefined,
      };
    } catch (err) {
      const isAbort =
        (err instanceof Error && err.name === "AbortError") ||
        (err instanceof DOMException && err.name === "AbortError");

      const errorMsg = isAbort
        ? `Превышен таймаут проверки здоровья WhatsApp-бота (${this.timeoutMs} мс)`
        : `Сбой соединения с WhatsApp-ботом: ${err instanceof Error ? err.message : String(err)}`;

      log.warn(
        { healthUrl, error: errorMsg },
        "[WhatsApp/Baileys] Сбой проверки здоровья бота",
      );

      return {
        status: "error",
        error: errorMsg,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Фабричная функция для создания экземпляра BaileysClient.
 */
export function createBaileysClient(options?: BaileysClientOptions): BaileysClient {
  return new BaileysClient(options);
}
