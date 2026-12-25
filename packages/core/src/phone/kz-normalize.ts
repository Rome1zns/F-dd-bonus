/**
 * Модуль автонормализации и форматирования казахстанских телефонных номеров.
 */

export class InvalidKzPhoneError extends Error {
  constructor(message: string = "Некорректный номер телефона РК", readonly rawInput?: string) {
    super(message);
    this.name = "InvalidKzPhoneError";
    Object.setPrototypeOf(this, InvalidKzPhoneError.prototype);
  }
}

/**
 * Канонический регулярный паттерн для казахстанских номеров телефонов: +77XXXXXXXXX (всего 12 символов).
 */
export const KZ_PHONE_REGEX = /^\+77\d{9}$/;

/**
 * Нормализует казахстанский номер телефона в канонический формат E.164 (+77XXXXXXXXX).
 *
 * Обрабатывает форматы:
 * - 87011234567 -> +77011234567 (замена ведущей 8 на +7)
 * - +77011234567 -> +77011234567
 * - 77011234567 -> +77011234567
 * - 7011234567 (10 цифр) -> +77011234567
 * - Строки с пробелами, скобками, дефисами: 8 (705) 123-45-67 -> +77051234567
 *
 * Валидирует: длина после нормализации ровно 12 символов (+77 + 9 цифр) / канонический формат ^\+77\d{9}$.
 * Если номер невалиден — выбрасывает InvalidKzPhoneError.
 */
export function normalizeKzPhone(raw: string): string {
  if (typeof raw !== "string") {
    throw new InvalidKzPhoneError("Номер телефона должен быть строкой", String(raw));
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    throw new InvalidKzPhoneError("Номер телефона не может быть пустым", raw);
  }

  // Проверка на наличие недопустимых символов (буквы, служебные спецсимволы)
  // Разрешены только цифры, +, скобки, дефисы, пробелы, точки
  if (/[^\d+\s\-().]/.test(trimmed)) {
    throw new InvalidKzPhoneError(`Номер телефона содержит недопустимые символы: "${raw}"`, raw);
  }

  // Знак + может быть только в начале номера и только один
  if (trimmed.includes("+")) {
    if (!trimmed.startsWith("+") || (trimmed.match(/\+/g) || []).length > 1) {
      throw new InvalidKzPhoneError(`Некорректное расположение знака "+": "${raw}"`, raw);
    }
  }

  // Если номер начинается с +, то для Казахстана префикс страны обязан быть +7
  if (trimmed.startsWith("+") && !trimmed.startsWith("+7")) {
    throw new InvalidKzPhoneError(`Номер не относится к коду зоны Казахстана (+7): "${raw}"`, raw);
  }

  // Извлекаем только цифры
  const digits = trimmed.replace(/\D/g, "");

  let normalized: string;
  if (digits.length === 11) {
    if (digits.startsWith("8")) {
      normalized = `+7${digits.slice(1)}`;
    } else if (digits.startsWith("7")) {
      normalized = `+${digits}`;
    } else {
      normalized = `+${digits}`;
    }
  } else if (digits.length === 10) {
    normalized = `+7${digits}`;
  } else {
    normalized = `+${digits}`;
  }

  if (!KZ_PHONE_REGEX.test(normalized)) {
    throw new InvalidKzPhoneError(`Некорректный казахстанский номер телефона: "${raw}"`, raw);
  }

  return normalized;
}

/**
 * Безопасная версия normalizeKzPhone: возвращает нормализованный номер или null,
 * если номер некорректен (без исключения).
 */
export function tryNormalizeKzPhone(raw: string): string | null {
  try {
    return normalizeKzPhone(raw);
  } catch {
    return null;
  }
}

/**
 * Проверяет, является ли строка валидным номером РК.
 */
export function isValidKzPhone(phone: string): boolean {
  return tryNormalizeKzPhone(phone) !== null;
}

/**
 * Форматирует +77011234567 в читаемый вид: +7 (701) 123-45-67.
 *
 * @throws {InvalidKzPhoneError} если номер невалиден.
 */
export function formatKzPhonePretty(phone: string): string {
  const normalized = normalizeKzPhone(phone);
  const operator = normalized.slice(2, 5);
  const part1 = normalized.slice(5, 8);
  const part2 = normalized.slice(8, 10);
  const part3 = normalized.slice(10, 12);

  return `+7 (${operator}) ${part1}-${part2}-${part3}`;
}
