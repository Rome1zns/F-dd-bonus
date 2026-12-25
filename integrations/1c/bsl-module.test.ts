import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

describe("Эталонный BSL-модуль 1С: «1С:Бухгалтерия для Казахстана» (Bonus24_1C_Module.bsl)", () => {
  const bslPath = path.resolve(__dirname, "Bonus24_1C_Module.bsl");

  // Вспомогательная функция для безопасной загрузки содержимого модуля
  function loadBslContent(): string {
    expect(
      fs.existsSync(bslPath),
      `Файл BSL-модуля не найден по пути: ${bslPath}`
    ).toBe(true);
    return fs.readFileSync(bslPath, "utf-8");
  }

  // Вспомогательная функция для удаления комментариев и строковых литералов
  // перед синтаксическим анализом ключевых слов BSL
  function stripCommentsAndStrings(code: string): string {
    // 1. Удаляем многострочные комментарии /* ... */ если есть
    const withoutBlockComments = code.replace(/\/\*[\s\S]*?\*\//g, "");
    // 2. Удаляем однострочные комментарии // ...
    const withoutLineComments = withoutBlockComments.replace(/\/\/.*$/gm, "");
    // 3. Удаляем строковые литералы 1C ("...""..."). В 1C кавычка экранируется как ""
    const withoutStrings = withoutLineComments.replace(/"(?:[^"\r\n]|"")*"/g, '""');
    return withoutStrings;
  }

  describe("Тест 1: Физическое существование и кодировка", () => {
    it("файл Bonus24_1C_Module.bsl существует", () => {
      expect(fs.existsSync(bslPath)).toBe(true);
    });

    it("файл сохранен в валидной кодировке UTF-8 без повреждений кириллицы", () => {
      const buffer = fs.readFileSync(bslPath);
      const content = buffer.toString("utf-8");

      // Проверка на символ замещения Unicode (признак битой кодировки)
      expect(content).not.toContain("\uFFFD");

      // Проверка наличия корректных кириллических символов
      expect(/[а-яА-ЯёЁ]/.test(content)).toBe(true);

      // Проверка типичных слов 1С
      expect(content).toMatch(/Функция|Процедура/iu);
    });

    it("размер файла соответствует полноценному модулю (> 300 строк)", () => {
      const content = loadBslContent();
      const lines = content.split(/\r?\n/);
      expect(lines.length).toBeGreaterThan(300);
    });
  });

  describe("Тест 2: Наличие обязательных экспортных процедур и функций", () => {
    const requiredExportMethods = [
      "Бонус24_ПолучитьНастройки",
      "Бонус24_ПоискКлиентаПоТелефону",
      "Бонус24_РассчитатьСкидкуЧека",
      "Бонус24_ЗафиксироватьЧек",
      "Бонус24_ОформитьВозврат",
      "Бонус24_ЗакрытьСмену",
      "Бонус24_СинхронизироватьКаталог",
    ];

    for (const methodName of requiredExportMethods) {
      it(`модуль содержит экспортный метод ${methodName}`, () => {
        const content = loadBslContent();
        // Регулярное выражение для поиска сигнатуры 1С с ключевым словом Экспорт
        // Поддерживает многострочные параметры: Функция ИмяМетода(...) Экспорт
        const exportRegex = new RegExp(
          `(?:Функция|Процедура)\\s+${methodName}(?:ПоУмолчанию)?\\s*\\([\\s\\S]*?\\)\\s+Экспорт(?![\\p{L}\\p{N}_])`,
          "iu"
        );
        expect(
          exportRegex.test(content),
          `Метод ${methodName} должен быть объявлен со спецификатором 'Экспорт'`
        ).toBe(true);
      });
    }
  });

  describe("Тест 3: Баланс синтаксических блоков 1С (BSL syntax balance)", () => {
    it("соблюден баланс блоков Функция / КонецФункции", () => {
      const cleanCode = stripCommentsAndStrings(loadBslContent());

      const openFunctions = cleanCode.match(/(?<!Конец)(?<![\p{L}\p{N}_])Функция(?![\p{L}\p{N}_])/giu) || [];
      const closeFunctions = cleanCode.match(/(?<![\p{L}\p{N}_])КонецФункции(?![\p{L}\p{N}_])/giu) || [];

      expect(
        openFunctions.length,
        `Количество открывающих 'Функция' (${openFunctions.length}) должно совпадать с 'КонецФункции' (${closeFunctions.length})`
      ).toBe(closeFunctions.length);
      expect(openFunctions.length).toBeGreaterThan(0);
    });

    it("соблюден баланс блоков Процедура / КонецПроцедуры", () => {
      const cleanCode = stripCommentsAndStrings(loadBslContent());

      const openProcedures = cleanCode.match(/(?<!Конец)(?<![\p{L}\p{N}_])Процедура(?![\p{L}\p{N}_])/giu) || [];
      const closeProcedures = cleanCode.match(/(?<![\p{L}\p{N}_])КонецПроцедуры(?![\p{L}\p{N}_])/giu) || [];

      expect(
        openProcedures.length,
        `Количество открывающих 'Процедура' (${openProcedures.length}) должно совпадать с 'КонецПроцедуры' (${closeProcedures.length})`
      ).toBe(closeProcedures.length);
      expect(openProcedures.length).toBeGreaterThan(0);
    });

    it("соблюден баланс блоков Попытка / Исключение / КонецПопытки", () => {
      const cleanCode = stripCommentsAndStrings(loadBslContent());

      const openTry = cleanCode.match(/(?<!Конец)(?<![\p{L}\p{N}_])Попытка(?![\p{L}\p{N}_])/giu) || [];
      const catchBlocks = cleanCode.match(/(?<![\p{L}\p{N}_])Исключение(?![\p{L}\p{N}_])/giu) || [];
      const closeTry = cleanCode.match(/(?<![\p{L}\p{N}_])КонецПопытки(?![\p{L}\p{N}_])/giu) || [];

      expect(
        openTry.length,
        `Количество 'Попытка' (${openTry.length}) должно совпадать с 'КонецПопытки' (${closeTry.length})`
      ).toBe(closeTry.length);

      expect(
        catchBlocks.length,
        `Количество 'Исключение' (${catchBlocks.length}) должно совпадать с 'Попытка' (${openTry.length})`
      ).toBe(openTry.length);

      expect(openTry.length).toBeGreaterThan(0);
    });

    it("соблюден баланс блоков Если / КонецЕсли (без учета ИначеЕсли)", () => {
      const cleanCode = stripCommentsAndStrings(loadBslContent());

      // Открывающий Если: исключаем ИначеЕсли и КонецЕсли
      const openIf = cleanCode.match(/(?<!(Иначе|Конец))(?<![\p{L}\p{N}_])Если(?![\p{L}\p{N}_])/giu) || [];
      const closeIf = cleanCode.match(/(?<![\p{L}\p{N}_])КонецЕсли(?![\p{L}\p{N}_])/giu) || [];

      expect(
        openIf.length,
        `Количество открывающих 'Если' (${openIf.length}) должно совпадать с 'КонецЕсли' (${closeIf.length})`
      ).toBe(closeIf.length);
      expect(openIf.length).toBeGreaterThan(0);
    });

    it("соблюден баланс циклов Цикл / КонецЦикла", () => {
      const cleanCode = stripCommentsAndStrings(loadBslContent());

      // В 1C цикл: Для ... Цикл / Пока ... Цикл. Закрывается КонецЦикла
      const openLoop = cleanCode.match(/(?<!Конец)(?<![\p{L}\p{N}_])Цикл(?![\p{L}\p{N}_])/giu) || [];
      const closeLoop = cleanCode.match(/(?<![\p{L}\p{N}_])КонецЦикла(?![\p{L}\p{N}_])/giu) || [];

      expect(
        openLoop.length,
        `Количество 'Цикл' (${openLoop.length}) должно совпадать с 'КонецЦикла' (${closeLoop.length})`
      ).toBe(closeLoop.length);
    });
  });

  describe("Тест 4: Проверка соблюдения кассовых стандартов и безопасности", () => {
    it("задан жесткий таймаут HTTP-соединения не более 2 секунд", () => {
      const content = loadBslContent();
      // Проверяем явное указание таймаута не более 2 сек (ТаймаутСекунд = 2 или константа таймаута 2)
      const hasTimeoutParam = /"ТаймаутСекунд",\s*[12]\b/iu.test(content);
      const hasTimeoutVar = /Таймаут\s*=\s*(?:\?\([^)]*,\s*[^,]*,\s*[12]\)|[12]\b)/iu.test(content);
      const hasHttpConnectionWithTimeout = /Новый\s+HTTPСоединение\s*\([^)]*,\s*[12]\s*(?:,|\))/iu.test(content);

      expect(
        hasTimeoutParam || hasTimeoutVar || hasHttpConnectionWithTimeout,
        "В модуле должен быть задан жесткий таймаут соединения <= 2 сек"
      ).toBe(true);
    });

    it("присутствует заголовок авторизации x-api-key", () => {
      const content = loadBslContent();
      expect(content).toMatch(/x-api-key/iu);
    });

    it("присутствует заголовок Content-Type: application/json", () => {
      const content = loadBslContent();
      expect(content).toMatch(/Content-Type/iu);
      expect(content).toMatch(/application\/json/iu);
    });

    it("используются штатные объекты 1С для HTTP и JSON", () => {
      const content = loadBslContent();
      expect(content).toMatch(/HTTPСоединение/iu);
      expect(content).toMatch(/HTTPЗапрос/iu);
      expect(content).toMatch(/ЗаписьJSON/iu);
      expect(content).toMatch(/ЧтениеJSON/iu);
    });

    it("реализована обработка сетевых сбоев в блоках Исключение (неблокирующий кассовый режим)", () => {
      const content = loadBslContent();
      expect(content).toMatch(/ОписаниеОшибки|ИнформацияОбОшибке/iu);
      expect(content).toMatch(/Исключение/iu);
    });
  });

  describe("Тест 5: Проверка соответствия путей REST API", () => {
    const requiredEndpoints = [
      "/api/v1/pos/customers/lookup",
      "/api/v1/pos/orders/calculate",
      "/api/v1/pos/orders/commit",
      "/api/v1/pos/orders/refund",
      "/api/v1/pos/shifts/close",
      "/api/v1/pos/catalog/sync",
    ];

    for (const endpoint of requiredEndpoints) {
      it(`модуль содержит путь эндпоинта ${endpoint}`, () => {
        const content = loadBslContent();
        // Проверяем наличие либо полного пути, либо префикса /api/v1 и относительного пути
        const relativePath = endpoint.replace("/api/v1", "");
        const hasFull = content.includes(endpoint);
        const hasPrefixAndRelative =
          content.includes("/api/v1") && content.includes(relativePath);

        expect(
          hasFull || hasPrefixAndRelative,
          `В модуле должен присутствовать эндпоинт ${endpoint} (или ПрефиксURL "/api/v1" с путем "${relativePath}")`
        ).toBe(true);
      });
    }
  });
});
