import { randomInt } from "node:crypto";
import pino from "pino";
import { normalizeKzPhone } from "../phone/kz-normalize.ts";
import type {
  OtpGenerateOptions,
  OtpGenerateResult,
  OtpSession,
  OtpVerifyResult,
} from "./types.ts";

const log = pino({ name: "otp-service" });

/** Время жизни кода по умолчанию в секундах (2 минуты) */
export const DEFAULT_OTP_TTL_SECONDS = 120;

/** Максимальное количество неверных попыток ввода по умолчанию */
export const DEFAULT_MAX_OTP_ATTEMPTS = 3;

/**
 * Сервис генерации и верификации 4-значных OTP-кодов
 * для центра медтехники «Домашний доктор» («Бонусная Система 24»).
 *
 * Особенности:
 * - Ровно 4-значный криптографически стойкий код (1000–9999) через crypto.randomInt.
 * - Привязка к нормализованному номеру телефона РК (+77XXXXXXXXX).
 * - Ограничение срока действия (по умолчанию 120 секунд).
 * - Блокировка сессии после 3 неверных попыток (MAX_ATTEMPTS_EXCEEDED).
 * - Защита от повторной верификации (VERIFIED сессия закрывается).
 * - Перегенерация кода для того же номера аннулирует предыдущую сессию.
 */
export class OtpService {
  private readonly sessions = new Map<string, OtpSession>();

  /**
   * Генерирует новый 4-значный OTP-код и сохраняет активную сессию.
   * Если для данного номера уже существовала сессия, она перезаписывается.
   *
   * @param phone Номер телефона в любом казахстанском формате
   * @param options Настройки TTL, лимита попыток и назначения
   * @returns Результат генерации с кодом и временем истечения
   */
  generate(phone: string, options?: OtpGenerateOptions): OtpGenerateResult {
    const normalizedPhone = normalizeKzPhone(phone);
    const ttlSeconds = options?.ttlSeconds ?? DEFAULT_OTP_TTL_SECONDS;
    const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_OTP_ATTEMPTS;

    // Генерация ровно 4 цифр в диапазоне [1000, 9999]
    const code = randomInt(1000, 10000).toString();

    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + ttlSeconds * 1000);

    const session: OtpSession = {
      phone: normalizedPhone,
      code,
      attempts: 0,
      maxAttempts,
      createdAt,
      expiresAt,
      status: "PENDING",
      purpose: options?.purpose,
    };

    this.sessions.set(normalizedPhone, session);

    log.info(
      {
        phone: normalizedPhone,
        ttlSeconds,
        maxAttempts,
        purpose: options?.purpose,
      },
      "[OTP] Сгенерирован 4-значный проверочный код"
    );

    return {
      phone: normalizedPhone,
      code,
      expiresAt,
      ttlSeconds,
    };
  }

  /**
   * Проверяет введенный клиентом OTP-код.
   *
   * @param phone Номер телефона в любом казахстанском формате
   * @param code Введенный пользователем код (4 цифры)
   * @returns Результат проверки со статусом и оставшимися попытками
   */
  verify(phone: string, code: string): OtpVerifyResult {
    const normalizedPhone = normalizeKzPhone(phone);
    const session = this.sessions.get(normalizedPhone);

    // 1. Проверка наличия сессии
    if (!session) {
      log.warn({ phone: normalizedPhone }, "[OTP] Сессия верификации не найдена");
      return {
        success: false,
        status: "EXPIRED",
        attemptsLeft: 0,
        error: "Активная OTP-сессия не найдена",
      };
    }

    // 2. Проверка уже завершенных сессий
    if (session.status === "VERIFIED") {
      log.warn({ phone: normalizedPhone }, "[OTP] Попытка повторной верификации уже подтвержденного кода");
      return {
        success: false,
        status: "VERIFIED",
        attemptsLeft: 0,
        error: "Код уже был успешно подтвержден",
      };
    }

    if (session.status === "EXPIRED") {
      log.warn({ phone: normalizedPhone }, "[OTP] Попытка верификации просроченного кода");
      return {
        success: false,
        status: "EXPIRED",
        attemptsLeft: 0,
        error: "Срок действия кода истек",
      };
    }

    if (session.status === "MAX_ATTEMPTS_EXCEEDED") {
      log.warn({ phone: normalizedPhone }, "[OTP] Попытка верификации при исчерпанном лимите попыток");
      return {
        success: false,
        status: "MAX_ATTEMPTS_EXCEEDED",
        attemptsLeft: 0,
        error: "Превышено максимальное количество попыток ввода кода",
      };
    }

    // 3. Проверка срока жизни (TTL)
    const now = new Date();
    if (now.getTime() > session.expiresAt.getTime()) {
      session.status = "EXPIRED";
      log.warn(
        { phone: normalizedPhone, expiresAt: session.expiresAt, now },
        "[OTP] Срок действия проверочного кода истек"
      );
      return {
        success: false,
        status: "EXPIRED",
        attemptsLeft: 0,
        error: "Срок действия кода истек",
      };
    }

    // 4. Сравнение кода
    const sanitizedCode = typeof code === "string" ? code.trim() : "";
    if (session.code === sanitizedCode) {
      session.status = "VERIFIED";
      const attemptsLeft = session.maxAttempts - session.attempts;

      log.info(
        { phone: normalizedPhone, purpose: session.purpose },
        "[OTP] Проверочный код успешно подтвержден"
      );

      return {
        success: true,
        status: "VERIFIED",
        attemptsLeft,
      };
    }

    // 5. Неверный код — инкремент счетчика попыток
    session.attempts += 1;

    if (session.attempts >= session.maxAttempts) {
      session.status = "MAX_ATTEMPTS_EXCEEDED";
      log.warn(
        {
          phone: normalizedPhone,
          attempts: session.attempts,
          maxAttempts: session.maxAttempts,
        },
        "[OTP] Превышен лимит попыток ввода кода"
      );
      return {
        success: false,
        status: "MAX_ATTEMPTS_EXCEEDED",
        attemptsLeft: 0,
        error: "Превышено максимальное количество попыток ввода кода",
      };
    }

    const attemptsLeft = session.maxAttempts - session.attempts;
    log.warn(
      {
        phone: normalizedPhone,
        attempts: session.attempts,
        attemptsLeft,
      },
      "[OTP] Введен неверный проверочный код"
    );

    return {
      success: false,
      status: "PENDING",
      attemptsLeft,
      error: `Неверный код подтверждения. Осталось попыток: ${attemptsLeft}`,
    };
  }

  /**
   * Возвращает текущую сессию для указанного номера телефона, если существует.
   *
   * @param phone Номер телефона в любом казахстанском формате
   */
  getSession(phone: string): OtpSession | undefined {
    const normalizedPhone = normalizeKzPhone(phone);
    return this.sessions.get(normalizedPhone);
  }

  /**
   * Удаляет сессию верификации для указанного номера телефона.
   *
   * @param phone Номер телефона в любом казахстанском формате
   */
  clear(phone: string): void {
    const normalizedPhone = normalizeKzPhone(phone);
    this.sessions.delete(normalizedPhone);
  }

  /**
   * Полностью очищает все активные сессии в памяти (для тестов или сброса).
   */
  clearAll(): void {
    this.sessions.clear();
  }
}

/**
 * Фабрика для создания нового независимого экземпляра OtpService.
 */
export function createOtpService(): OtpService {
  return new OtpService();
}

/**
 * Глобальный синглтон сервиса OTP для использования в приложении.
 */
export const otpService = createOtpService();
