import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidKzPhoneError } from "../phone/kz-normalize.ts";
import {
  DEFAULT_MAX_OTP_ATTEMPTS,
  DEFAULT_OTP_TTL_SECONDS,
  OtpService,
  createOtpService,
  otpService,
} from "./otp-service.ts";

describe("OtpService — генерация и проверка 4-значных OTP-кодов («Бонусная Система 24»)", () => {
  let service: OtpService;

  beforeEach(() => {
    service = createOtpService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("1. Генерация 4-значного кода в диапазоне 1000..9999", () => {
    it("генерирует ровно 4 цифры и числовое значение от 1000 до 9999", () => {
      const phone = "+77051234567";

      for (let i = 0; i < 50; i++) {
        const result = service.generate(phone);

        expect(result.code).toMatch(/^\d{4}$/);
        const numeric = Number.parseInt(result.code, 10);
        expect(numeric).toBeGreaterThanOrEqual(1000);
        expect(numeric).toBeLessThanOrEqual(9999);
      }
    });

    it("устанавливает TTL по умолчанию ровно 120 секунд", () => {
      const startTime = new Date("2026-12-22T12:00:00.000Z");
      vi.setSystemTime(startTime);

      const result = service.generate("+77011234567");

      expect(result.ttlSeconds).toBe(DEFAULT_OTP_TTL_SECONDS);
      expect(result.ttlSeconds).toBe(120);

      const expectedExpiresAt = new Date(startTime.getTime() + 120 * 1000);
      expect(result.expiresAt.getTime()).toBe(expectedExpiresAt.getTime());
    });

    it("поддерживает кастомные параметры TTL, лимита попыток и назначения (purpose)", () => {
      const result = service.generate("+77011234567", {
        ttlSeconds: 60,
        maxAttempts: 5,
        purpose: "LOYALTY_REDEMPTION",
      });

      expect(result.ttlSeconds).toBe(60);

      const session = service.getSession("+77011234567");
      expect(session).toBeDefined();
      expect(session?.maxAttempts).toBe(5);
      expect(session?.purpose).toBe("LOYALTY_REDEMPTION");
      expect(session?.status).toBe("PENDING");
      expect(session?.attempts).toBe(0);
    });
  });

  describe("2. Нормализация казахстанских номеров телефонов", () => {
    it("нормализует номера в различных форматах (8701..., +7705..., с дефисами и скобками)", () => {
      const rawVariants = [
        "8 (701) 123-45-67",
        "87011234567",
        "+7 701 123 45 67",
        "77011234567",
      ];

      for (const raw of rawVariants) {
        const res = service.generate(raw);
        expect(res.phone).toBe("+77011234567");

        const session = service.getSession(raw);
        expect(session).toBeDefined();
        expect(session?.phone).toBe("+77011234567");
      }
    });

    it("позволяет верифицировать код, переданный в альтернативном формате того же номера", () => {
      const gen = service.generate("87051112233");
      expect(gen.phone).toBe("+77051112233");

      // Проверяем ввод с другого строкового формата
      const verifyResult = service.verify("+7 (705) 111-22-33", gen.code);
      expect(verifyResult.success).toBe(true);
      expect(verifyResult.status).toBe("VERIFIED");
    });

    it("выбрасывает InvalidKzPhoneError при попытке использовать невалидный номер", () => {
      expect(() => service.generate("не_номер")).toThrow(InvalidKzPhoneError);
      expect(() => service.verify("+1234567890", "1234")).toThrow(InvalidKzPhoneError);
    });
  });

  describe("3. Успешная верификация правильного кода", () => {
    it("переводит сессию в VERIFIED и возвращает success: true", () => {
      const gen = service.generate("+77079998877");
      const res = service.verify("+77079998877", gen.code);

      expect(res.success).toBe(true);
      expect(res.status).toBe("VERIFIED");
      expect(res.attemptsLeft).toBe(DEFAULT_MAX_OTP_ATTEMPTS);
      expect(res.error).toBeUndefined();

      const session = service.getSession("+77079998877");
      expect(session?.status).toBe("VERIFIED");
    });

    it("успешно верифицирует код, содержащий пробелы по краям (trimming)", () => {
      const gen = service.generate("+77079998877");
      const res = service.verify("+77079998877", `  ${gen.code}  `);

      expect(res.success).toBe(true);
      expect(res.status).toBe("VERIFIED");
    });

    it("возвращает ошибку, если сессия для номера не найдена", () => {
      const res = service.verify("+77010000000", "1234");

      expect(res.success).toBe(false);
      expect(res.status).toBe("EXPIRED");
      expect(res.attemptsLeft).toBe(0);
      expect(res.error).toContain("Активная OTP-сессия не найдена");
    });
  });

  describe("4. Неверный ввод кода и уменьшение оставшихся попыток (3 -> 2 -> 1 -> 0)", () => {
    it("пошагово уменьшает счетчик попыток при неверном вводе", () => {
      const gen = service.generate("+77011112233");
      const wrongCode = gen.code === "9999" ? "1111" : "9999";

      // Попытка 1
      const res1 = service.verify("+77011112233", wrongCode);
      expect(res1.success).toBe(false);
      expect(res1.status).toBe("PENDING");
      expect(res1.attemptsLeft).toBe(2);
      expect(res1.error).toContain("Осталось попыток: 2");

      // Попытка 2
      const res2 = service.verify("+77011112233", wrongCode);
      expect(res2.success).toBe(false);
      expect(res2.status).toBe("PENDING");
      expect(res2.attemptsLeft).toBe(1);
      expect(res2.error).toContain("Осталось попыток: 1");

      // Попытка 3 (последняя)
      const res3 = service.verify("+77011112233", wrongCode);
      expect(res3.success).toBe(false);
      expect(res3.status).toBe("MAX_ATTEMPTS_EXCEEDED");
      expect(res3.attemptsLeft).toBe(0);
      expect(res3.error).toContain("Превышено максимальное количество попыток");

      const session = service.getSession("+77011112233");
      expect(session?.status).toBe("MAX_ATTEMPTS_EXCEEDED");
      expect(session?.attempts).toBe(3);
    });

    it("позволяет ввести правильный код на 2-й или 3-й попытке до блокировки", () => {
      const gen = service.generate("+77011112233");
      const wrongCode = gen.code === "9999" ? "1111" : "9999";

      // 1-я ошибка
      service.verify("+77011112233", wrongCode);

      // 2-я попытка верная
      const res = service.verify("+77011112233", gen.code);
      expect(res.success).toBe(true);
      expect(res.status).toBe("VERIFIED");
      expect(res.attemptsLeft).toBe(2); // 3 - 1 = 2
    });

    it("блокирует ввод даже правильного кода после исчерпания всех 3 попыток", () => {
      const gen = service.generate("+77011112233");
      const wrongCode = gen.code === "9999" ? "1111" : "9999";

      service.verify("+77011112233", wrongCode);
      service.verify("+77011112233", wrongCode);
      service.verify("+77011112233", wrongCode); // Заблокировано

      // Теперь вводим правильный код
      const res = service.verify("+77011112233", gen.code);
      expect(res.success).toBe(false);
      expect(res.status).toBe("MAX_ATTEMPTS_EXCEEDED");
      expect(res.attemptsLeft).toBe(0);
      expect(res.error).toContain("Превышено максимальное количество попыток");
    });
  });

  describe("5. Истечение срока жизни (симуляция таймера) со статусом EXPIRED", () => {
    it("успешно верифицирует код за секунду до истечения TTL (119 секунд)", () => {
      vi.useFakeTimers();
      const startTime = new Date("2026-12-22T10:00:00.000Z");
      vi.setSystemTime(startTime);

      const gen = service.generate("+77012223344");

      // Сдвигаем время на 119 секунд
      vi.advanceTimersByTime(119 * 1000);

      const res = service.verify("+77012223344", gen.code);
      expect(res.success).toBe(true);
      expect(res.status).toBe("VERIFIED");
    });

    it("отклоняет код со статусом EXPIRED после истечения 120 секунд", () => {
      vi.useFakeTimers();
      const startTime = new Date("2026-12-22T10:00:00.000Z");
      vi.setSystemTime(startTime);

      const gen = service.generate("+77012223344");

      // Сдвигаем время на 121 секунду (после expiresAt)
      vi.advanceTimersByTime(121 * 1000);

      const res = service.verify("+77012223344", gen.code);
      expect(res.success).toBe(false);
      expect(res.status).toBe("EXPIRED");
      expect(res.attemptsLeft).toBe(0);
      expect(res.error).toContain("Срок действия кода истек");

      const session = service.getSession("+77012223344");
      expect(session?.status).toBe("EXPIRED");
    });

    it("не позволяет повторно верифицировать сессию, перешедшую в EXPIRED", () => {
      vi.useFakeTimers();
      const startTime = new Date("2026-12-22T10:00:00.000Z");
      vi.setSystemTime(startTime);

      const gen = service.generate("+77012223344");
      vi.advanceTimersByTime(130 * 1000);

      // Первая попытка после истечения срока
      service.verify("+77012223344", gen.code);

      // Вторая попытка
      const res = service.verify("+77012223344", gen.code);
      expect(res.success).toBe(false);
      expect(res.status).toBe("EXPIRED");
    });
  });

  describe("6. Защита от повторного использования уже проверенного кода (VERIFIED)", () => {
    it("отклоняет повторное использование успешно верифицированного кода", () => {
      const gen = service.generate("+77015556677");

      // Первая верификация — успешна
      const firstRes = service.verify("+77015556677", gen.code);
      expect(firstRes.success).toBe(true);
      expect(firstRes.status).toBe("VERIFIED");

      // Вторая верификация тем же кодом — должна быть отклонена
      const secondRes = service.verify("+77015556677", gen.code);
      expect(secondRes.success).toBe(false);
      expect(secondRes.status).toBe("VERIFIED");
      expect(secondRes.attemptsLeft).toBe(0);
      expect(secondRes.error).toContain("уже был успешно подтвержден");
    });
  });

  describe("7. Перегенерация кода аннулирует старый", () => {
    it("аннулирует предыдущий код при вызове generate для того же номера", () => {
      const firstGen = service.generate("+77017778899");
      const firstCode = firstGen.code;

      // Делаем одну неверную попытку
      service.verify("+77017778899", "0000");
      expect(service.getSession("+77017778899")?.attempts).toBe(1);

      // Клиент запрашивает новый код (resend)
      const secondGen = service.generate("+77017778899");
      const secondCode = secondGen.code;

      const session = service.getSession("+77017778899");
      expect(session?.code).toBe(secondCode);
      expect(session?.attempts).toBe(0);
      expect(session?.status).toBe("PENDING");

      // Старый код больше не должен подходить (если они случайно не совпали)
      if (firstCode !== secondCode) {
        const oldVerify = service.verify("+77017778899", firstCode);
        expect(oldVerify.success).toBe(false);
      }

      // Новый код подтверждается успешно
      const newVerify = service.verify("+77017778899", secondCode);
      expect(newVerify.success).toBe(true);
      expect(newVerify.status).toBe("VERIFIED");
    });
  });

  describe("8. Управление сессиями: getSession, clear, clearAll, синглтон", () => {
    it("метод clear удаляет сессию для указанного номера", () => {
      service.generate("+77013334455");
      expect(service.getSession("+77013334455")).toBeDefined();

      service.clear("+77013334455");
      expect(service.getSession("+77013334455")).toBeUndefined();
    });

    it("метод clearAll очищает все сессии", () => {
      service.generate("+77011111111");
      service.generate("+77012222222");

      service.clearAll();

      expect(service.getSession("+77011111111")).toBeUndefined();
      expect(service.getSession("+77012222222")).toBeUndefined();
    });

    it("синглтон otpService является экземпляром OtpService", () => {
      expect(otpService).toBeInstanceOf(OtpService);
    });
  });
});
