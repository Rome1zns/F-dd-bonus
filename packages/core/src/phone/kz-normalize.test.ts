import { describe, expect, it } from "vitest";
import {
  formatKzPhonePretty,
  InvalidKzPhoneError,
  isValidKzPhone,
  normalizeKzPhone,
  tryNormalizeKzPhone,
} from "./kz-normalize.ts";

describe("normalizeKzPhone — нормализация телефонных номеров Казахстана", () => {
  describe("Ввод с ведущей восьмеркой (87XX...)", () => {
    it.each([
      ["87011234567", "+77011234567"],
      ["87021234567", "+77021234567"],
      ["87051234567", "+77051234567"],
      ["87071234567", "+77071234567"],
      ["87081234567", "+77081234567"],
      ["87471234567", "+77471234567"],
      ["87711234567", "+77711234567"],
      ["87751234567", "+77751234567"],
      ["87771234567", "+77771234567"],
      ["87781234567", "+77781234567"],
    ])("приводит %s к %s", (input, expected) => {
      expect(normalizeKzPhone(input)).toBe(expected);
    });
  });

  describe("Ввод с ведущей семеркой без плюса (77XX...)", () => {
    it.each([
      ["77011234567", "+77011234567"],
      ["77059998877", "+77059998877"],
      ["77771234567", "+77771234567"],
      ["77470001122", "+77470001122"],
    ])("приводит %s к %s", (input, expected) => {
      expect(normalizeKzPhone(input)).toBe(expected);
    });
  });

  describe("Ввод в международном формате с +7 (+77XX...)", () => {
    it.each([
      ["+77011234567", "+77011234567"],
      ["+77051234567", "+77051234567"],
      ["+77771234567", "+77771234567"],
      ["+77479876543", "+77479876543"],
    ])("сохраняет канонический вид для %s -> %s", (input, expected) => {
      expect(normalizeKzPhone(input)).toBe(expected);
    });
  });

  describe("Ввод 10 цифр (без кода страны, 7XX...)", () => {
    it.each([
      ["7011234567", "+77011234567"],
      ["7059998877", "+77059998877"],
      ["7771234567", "+77771234567"],
      ["7471112233", "+77471112233"],
      ["7085554433", "+77085554433"],
    ])("добавляет код страны +7 для 10-значного номера %s -> %s", (input, expected) => {
      expect(normalizeKzPhone(input)).toBe(expected);
    });
  });

  describe("Ввод с различными разделителями (скобки, дефисы, пробелы, точки)", () => {
    it.each([
      ["8 (701) 123-45-67", "+77011234567"],
      ["+7 705 999 88 77", "+77059998877"],
      ["8-771-000-11-22", "+77710001122"],
      ["+7 (777) 123.45.67", "+77771234567"],
      ["8.708.999.00.11", "+77089990011"],
      ["  8 (747) 555-66-77  ", "+77475556677"],
      ["+7 ( 702 ) 123 - 45 - 67", "+77021234567"],
      ["701-123-45-67", "+77011234567"],
      ["(705) 123 45 67", "+77051234567"],
    ])("очищает разделители и нормализует %s в %s", (input, expected) => {
      expect(normalizeKzPhone(input)).toBe(expected);
    });
  });

  describe("Идемпотентность нормализации", () => {
    it("повторная нормализация возвращает тот же результат", () => {
      const raw = "8 (701) 123-45-67";
      const first = normalizeKzPhone(raw);
      const second = normalizeKzPhone(first);
      expect(second).toBe(first);
      expect(second).toBe("+77011234567");
    });
  });

  describe("Ошибочные сценарии (normalizeKzPhone выбрасывает InvalidKzPhoneError)", () => {
    describe("Пустая строка и пробельные символы", () => {
      it.each([
        ["пустая строка", ""],
        ["только пробелы", "   "],
        ["табуляции", "\t\t"],
        ["перевод строки", "\n"],
      ])("выбрасывает ошибку при: %s", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Недостаточная длина", () => {
      it.each([
        ["слишком короткий (6 цифр)", "701123"],
        ["слишком короткий (7 цифр)", "8701123"],
        ["слишком короткий (9 цифр)", "701123456"],
        ["одна цифра", "7"],
      ])("выбрасывает ошибку при: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Избыточная длина", () => {
      it.each([
        ["12 цифр", "870112345678"],
        ["13 цифр", "8701123456789"],
        ["15 цифр", "+770112345678901"],
      ])("выбрасывает ошибку при: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Номера других стран", () => {
      it.each([
        ["США (+1)", "+1 555 123 4567"],
        ["Узбекистан (+998)", "+998 90 123 4567"],
        ["Кыргызстан (+996)", "+996 555 123 456"],
        ["Россия (+7 9XX)", "+7 903 123 45 67"],
        ["Россия с 8 (89XX)", "89031234567"],
        ["Беларусь (+375)", "+375 29 123 45 67"],
        ["Великобритания (+44)", "+44 20 7946 0958"],
      ])("выбрасывает ошибку для иностранного номера: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Буквенный или мусорный ввод", () => {
      it.each([
        ["латинские буквы", "8701abcdefg"],
        ["русские буквы", "8701телефон"],
        ["символы и буквы", "hello world"],
        ["спецсимволы @#$", "+7701123@567"],
        ["HTML инъекция", "<script>alert(1)</script>"],
        ["SQL инъекция", "87011234567; DROP TABLE users;"],
      ])("выбрасывает ошибку при мусорном вводе: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Некорректный префикс оператора", () => {
      it.each([
        ["префикс не на 7 (например 10-значный номер 6011234567)", "6011234567"],
        ["11-значный номер 86011234567", "86011234567"],
        ["11-значный номер 76011234567 (не 77...)", "76011234567"],
        ["11-значный номер, начинающийся с 1", "12345678901"],
        ["11-значный номер, начинающийся с 9", "90112345678"],
      ])("выбрасывает ошибку при невалидном префиксе: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });

    describe("Некорректное использование знака плюса", () => {
      it.each([
        ["плюс в середине номера", "8+7011234567"],
        ["плюс в конце номера", "77011234567+"],
        ["два знака плюса", "++77011234567"],
        ["плюс после скобки", "(+7) 701 123 45 67"],
      ])("выбрасывает ошибку при: %s (%s)", (_, input) => {
        expect(() => normalizeKzPhone(input)).toThrow(InvalidKzPhoneError);
      });
    });
  });
});

describe("tryNormalizeKzPhone — безопасная нормализация", () => {
  it("возвращает канонический номер для валидных вариантов", () => {
    expect(tryNormalizeKzPhone("8 (701) 123-45-67")).toBe("+77011234567");
    expect(tryNormalizeKzPhone("+77051112233")).toBe("+77051112233");
    expect(tryNormalizeKzPhone("7771234567")).toBe("+77771234567");
  });

  it("возвращает null для невалидных вариантов", () => {
    expect(tryNormalizeKzPhone("")).toBeNull();
    expect(tryNormalizeKzPhone("123")).toBeNull();
    expect(tryNormalizeKzPhone("+1 555 123 4567")).toBeNull();
    expect(tryNormalizeKzPhone("8701abcdefg")).toBeNull();
    expect(tryNormalizeKzPhone("+7 903 123 45 67")).toBeNull();
  });
});

describe("isValidKzPhone — предикат валидности", () => {
  it.each([
    ["87011234567", true],
    ["+77059998877", true],
    ["8 (777) 123-45-67", true],
    ["7011234567", true],
    ["+7 747 000 11 22", true],
    ["", false],
    ["   ", false],
    ["701123", false],
    ["8701123456789", false],
    ["+1 555 123 4567", false],
    ["+998 90 123 4567", false],
    ["+7 903 123 45 67", false],
    ["8701abc4567", false],
  ])("isValidKzPhone(%s) === %s", (input, expected) => {
    expect(isValidKzPhone(input)).toBe(expected);
  });
});

describe("formatKzPhonePretty — форматирование для отображения", () => {
  it.each([
    ["87011234567", "+7 (701) 123-45-67"],
    ["+77059998877", "+7 (705) 999-88-77"],
    ["7771234567", "+7 (777) 123-45-67"],
    ["8-747-111-22-33", "+7 (747) 111-22-33"],
    ["+7 (708) 555-44-33", "+7 (708) 555-44-33"],
  ])("красиво форматирует %s -> %s", (input, expected) => {
    expect(formatKzPhonePretty(input)).toBe(expected);
  });

  it("выбрасывает InvalidKzPhoneError при попытке форматирования невалидного номера", () => {
    expect(() => formatKzPhonePretty("invalid-phone")).toThrow(InvalidKzPhoneError);
    expect(() => formatKzPhonePretty("+1 555 123 4567")).toThrow(InvalidKzPhoneError);
    expect(() => formatKzPhonePretty("")).toThrow(InvalidKzPhoneError);
  });
});

describe("InvalidKzPhoneError — класс ошибки", () => {
  it("использует дефолтное сообщение, если сообщение не передано", () => {
    const err = new InvalidKzPhoneError();
    expect(err.message).toBe("Некорректный номер телефона РК");
    expect(err.name).toBe("InvalidKzPhoneError");
    expect(err.rawInput).toBeUndefined();
  });

  it("выбрасывает ошибку, если передан не-строковый аргумент", () => {
    // @ts-expect-error Проверка передачи невалидного типа в runtime
    expect(() => normalizeKzPhone(12345678901)).toThrow(InvalidKzPhoneError);
    // @ts-expect-error Проверка передачи null в runtime
    expect(() => normalizeKzPhone(null)).toThrow(InvalidKzPhoneError);
  });

  it("содержит имя ошибки, понятное сообщение и исходное значение rawInput", () => {
    const raw = "not-a-phone";
    try {
      normalizeKzPhone(raw);
      expect.unreachable("Ожидался выброс ошибки");
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidKzPhoneError);
      if (err instanceof InvalidKzPhoneError) {
        expect(err.name).toBe("InvalidKzPhoneError");
        expect(err.rawInput).toBe(raw);
        expect(err.message).toContain(raw);
      }
    }
  });
});
