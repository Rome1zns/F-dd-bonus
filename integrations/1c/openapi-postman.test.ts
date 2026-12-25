import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

describe("Этап 13: Документация «под ключ» (OpenAPI, Postman, Руководство 1С)", () => {
  const openapiPath = path.resolve(__dirname, "openapi.json");
  const postmanPath = path.resolve(__dirname, "Bonus24_Postman_Collection.json");
  const readmePath = path.resolve(__dirname, "README_1C_INTEGRATION.md");

  describe("1. Спецификация OpenAPI 3.0.3 (openapi.json)", () => {
    it("файл openapi.json физически существует", () => {
      expect(fs.existsSync(openapiPath), `Файл не найден: ${openapiPath}`).toBe(true);
    });

    it("файл является валидным JSON и соответствует стандарту OpenAPI 3.0.3", () => {
      const rawContent = fs.readFileSync(openapiPath, "utf-8");
      let json: any;
      expect(() => {
        json = JSON.parse(rawContent);
      }).not.toThrow();

      expect(json.openapi).toBe("3.0.3");
      expect(json.info).toBeDefined();
      expect(typeof json.info.title).toBe("string");
      expect(typeof json.info.version).toBe("string");
      expect(Array.isArray(json.servers)).toBe(true);
      expect(json.servers.length).toBeGreaterThan(0);
      expect(json.paths).toBeDefined();
      expect(json.components).toBeDefined();
      expect(json.components.schemas).toBeDefined();
      expect(json.components.securitySchemes).toBeDefined();
    });

    it("содержит схему авторизации ApiKeyAuth по заголовку x-api-key", () => {
      const json = JSON.parse(fs.readFileSync(openapiPath, "utf-8"));
      const apiKeyAuth = json.components.securitySchemes.ApiKeyAuth;
      expect(apiKeyAuth).toBeDefined();
      expect(apiKeyAuth.type).toBe("apiKey");
      expect(apiKeyAuth.in).toBe("header");
      expect(apiKeyAuth.name).toBe("x-api-key");
    });

    const expectedRoutes = [
      "/pos/customers/lookup",
      "/pos/orders/calculate",
      "/pos/orders/commit",
      "/pos/orders/refund",
      "/pos/shifts/close",
      "/pos/catalog/sync",
    ];

    for (const route of expectedRoutes) {
      it(`содержит обязательный кассовый эндпоинт POST ${route} с ответом 200`, () => {
        const json = JSON.parse(fs.readFileSync(openapiPath, "utf-8"));
        const pathItem = json.paths[route];
        expect(pathItem, `Маршрут ${route} отсутствует в paths`).toBeDefined();
        expect(pathItem.post, `У маршрута ${route} отсутствует метод POST`).toBeDefined();

        const postOp = pathItem.post;
        expect(postOp.responses).toBeDefined();
        expect(postOp.responses["200"], `У маршрута ${route} отсутствует описание ответа 200`).toBeDefined();

        const response200 = postOp.responses["200"];
        expect(response200.content).toBeDefined();
        expect(response200.content["application/json"]).toBeDefined();
        expect(response200.content["application/json"].schema).toBeDefined();
      });
    }

    it("определяет все ключевые DTO-схемы в components.schemas", () => {
      const json = JSON.parse(fs.readFileSync(openapiPath, "utf-8"));
      const schemas = json.components.schemas;

      const requiredSchemas = [
        "CustomerLookupInput",
        "CustomerLookupOutput",
        "OrderCalculateInput",
        "OrderCalculateOutput",
        "OrderCommitInput",
        "OrderCommitOutput",
        "OrderRefundInput",
        "OrderRefundOutput",
        "ShiftCloseInput",
        "ShiftCloseOutput",
        "CatalogSyncInput",
        "CatalogSyncOutput",
      ];

      for (const schemaName of requiredSchemas) {
        expect(schemas[schemaName], `Схема ${schemaName} отсутствует в components.schemas`).toBeDefined();
        expect(schemas[schemaName].type).toBe("object");
      }
    });
  });

  describe("2. Коллекция Postman v2.1.0 (Bonus24_Postman_Collection.json)", () => {
    it("файл Bonus24_Postman_Collection.json физически существует", () => {
      expect(fs.existsSync(postmanPath), `Файл не найден: ${postmanPath}`).toBe(true);
    });

    it("файл является валидным JSON в формате Postman v2.1.0", () => {
      const rawContent = fs.readFileSync(postmanPath, "utf-8");
      let json: any;
      expect(() => {
        json = JSON.parse(rawContent);
      }).not.toThrow();

      expect(json.info).toBeDefined();
      expect(json.info.schema).toBe("https://schema.getpostman.com/json/collection/v2.1.0/collection.json");
      expect(json.info.name).toBeDefined();
    });

    it("содержит обязательные переменные коллекции baseUrl и apiKey", () => {
      const json = JSON.parse(fs.readFileSync(postmanPath, "utf-8"));
      expect(Array.isArray(json.variable)).toBe(true);

      const variableKeys = json.variable.map((v: any) => v.key);
      expect(variableKeys).toContain("baseUrl");
      expect(variableKeys).toContain("apiKey");
    });

    it("содержит авторизацию apikey в заголовке x-api-key", () => {
      const json = JSON.parse(fs.readFileSync(postmanPath, "utf-8"));
      expect(json.auth).toBeDefined();
      expect(json.auth.type).toBe("apikey");
      expect(Array.isArray(json.auth.apikey)).toBe(true);

      const headerKey = json.auth.apikey.find((item: any) => item.key === "key");
      expect(headerKey?.value).toBe("x-api-key");
    });

    it("содержит ровно 6 запросов, соответствующих кассовым эндпоинтам", () => {
      const json = JSON.parse(fs.readFileSync(postmanPath, "utf-8"));
      expect(Array.isArray(json.item)).toBe(true);
      expect(json.item.length).toBe(6);

      const expectedPaths = [
        "/pos/customers/lookup",
        "/pos/orders/calculate",
        "/pos/orders/commit",
        "/pos/orders/refund",
        "/pos/shifts/close",
        "/pos/catalog/sync",
      ];

      for (const expectedPath of expectedPaths) {
        const found = json.item.some((item: any) => {
          const rawUrl = item.request?.url?.raw || "";
          return rawUrl.includes(expectedPath);
        });
        expect(found, `Запрос с путем ${expectedPath} не найден в коллекции Postman`).toBe(true);
      }
    });

    it("каждый запрос содержит проверочные тесты pm.test со статусом 200", () => {
      const json = JSON.parse(fs.readFileSync(postmanPath, "utf-8"));

      for (const item of json.item) {
        expect(Array.isArray(item.event), `Запрос "${item.name}" не имеет событий event`).toBe(true);

        const testEvent = item.event.find((e: any) => e.listen === "test");
        expect(testEvent, `Запрос "${item.name}" не имеет тестового скрипта listen: 'test'`).toBeDefined();

        const scriptLines = testEvent.script?.exec || [];
        const fullScript = Array.isArray(scriptLines) ? scriptLines.join("\n") : String(scriptLines);

        expect(fullScript, `Запрос "${item.name}" должен содержать pm.test`).toContain("pm.test");
        expect(
          fullScript.includes("status(200)") || fullScript.includes("to.have.status(200)"),
          `Запрос "${item.name}" должен проверять статус ответа 200`
        ).toBe(true);
      }
    });
  });

  describe("3. Руководство для программиста 1С (README_1C_INTEGRATION.md)", () => {
    it("файл README_1C_INTEGRATION.md физически существует", () => {
      expect(fs.existsSync(readmePath), `Файл не найден: ${readmePath}`).toBe(true);
    });

    it("размер файла превышает 200 строк исчерпывающего руководства", () => {
      const content = fs.readFileSync(readmePath, "utf-8");
      const lines = content.split(/\r?\n/);
      expect(lines.length).toBeGreaterThan(200);
    });

    it("содержит обязательные ключевые разделы и термины", () => {
      const content = fs.readFileSync(readmePath, "utf-8");

      const requiredSections = [
        "Архитектура",
        "Чек ККМ",
        "x-api-key",
        "Таймаут 2 секунды",
        "Сверка смен",
      ];

      for (const section of requiredSections) {
        expect(
          content.includes(section),
          `Руководство 1С должно содержать раздел/ключевое понятие: "${section}"`
        ).toBe(true);
      }
    });

    it("содержит архитектурную схему (Mermaid) и все 5 шагов внедрения BSL", () => {
      const content = fs.readFileSync(readmePath, "utf-8");

      expect(content).toContain("mermaid");
      expect(content).toContain("Шаг 1");
      expect(content).toContain("Шаг 2");
      expect(content).toContain("Шаг 3");
      expect(content).toContain("Шаг 4");
      expect(content).toContain("Шаг 5");
      expect(content).toContain("Бонус24_Интеграция");
    });

    it("содержит описание отказоустойчивости (Offline-first) и таблицу кодов ошибок", () => {
      const content = fs.readFileSync(readmePath, "utf-8");

      expect(content).toMatch(/Offline-first|Неблокирующий/i);
      expect(content).toContain("200");
      expect(content).toContain("400");
      expect(content).toContain("401");
      expect(content).toContain("404");
      expect(content).toContain("500");
    });
  });
});
