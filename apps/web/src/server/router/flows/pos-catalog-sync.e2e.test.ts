import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import {
  E2E_ENABLED,
  TEST_DB_URL,
  deleteTestKey,
  getTestDb,
  makeClient,
  mintTestKey,
  rawRequest,
} from "./_helpers";

let db: Db | undefined;
let token: string | undefined;
let prefix: string | undefined;

const TEST_SKUS = [
  "MED-OMRON-M2",
  "MED-ARMED-FS913",
  "MED-BWELL-PRO110",
  "MED-MICROLIFE-BP",
  "MED-HTTP-TEST-1C",
  "MED-DUP-BATCH-TEST",
];

beforeAll(async () => {
  if (!E2E_ENABLED || !TEST_DB_URL) return;
  ({ db } = await getTestDb(TEST_DB_URL));
  const minted = await mintTestKey(db);
  token = minted.token;
  prefix = minted.prefix;

  // Очищаем тестовые товары перед запуском
  await db
    .delete(schema.posProduct)
    .where(inArray(schema.posProduct.sku, TEST_SKUS));
}, 30_000);

afterAll(async () => {
  if (db) {
    await db
      .delete(schema.posProduct)
      .where(inArray(schema.posProduct.sku, TEST_SKUS));

    if (prefix) await deleteTestKey(db, prefix);
  }
});

describe.skipIf(!E2E_ENABLED)(
  "POS 1C Catalog Synchronization (/pos/catalog/sync)",
  () => {
    it("Test 1: Initial catalog import — creates medical equipment items with correct prices and stock", async () => {
      if (!token || !db) throw new Error("setup failed");
      const client = makeClient(token);

      const batch1 = [
        {
          sku: "MED-OMRON-M2",
          name: "Тонометр автоматический Omron M2 Basic",
          brand: "Omron",
          priceCents: 24_500,
          stockQuantity: 15,
          category: "Тонометры",
        },
        {
          sku: "MED-ARMED-FS913",
          name: "Ходунки складные Armed FS913L",
          brand: "Armed",
          priceCents: 18_900,
          stockQuantity: 8,
          category: "Реабилитация",
        },
        {
          sku: "MED-BWELL-PRO110",
          name: "Ингалятор компрессорный B.Well PRO-110",
          brand: "B.Well",
          priceCents: 16_500,
          stockQuantity: 12,
          category: "Ингаляторы",
        },
      ];

      const res = await client.pos.catalogSync({
        items: batch1,
        syncSource: "1C_ENTERPRISE",
      });

      expect(res.processedCount).toBe(3);
      expect(res.createdCount).toBe(3);
      expect(res.updatedCount).toBe(0);
      expect(res.items).toHaveLength(3);
      expect(res.syncedAt).toBeDefined();

      // Проверка записей в базе данных
      const dbRows = await db
        .select()
        .from(schema.posProduct)
        .where(
          inArray(schema.posProduct.sku, [
            "MED-OMRON-M2",
            "MED-ARMED-FS913",
            "MED-BWELL-PRO110",
          ]),
        );

      expect(dbRows).toHaveLength(3);

      const omron = dbRows.find((r) => r.sku === "MED-OMRON-M2");
      expect(omron).toBeDefined();
      expect(omron?.name).toBe("Тонометр автоматический Omron M2 Basic");
      expect(omron?.brand).toBe("Omron");
      expect(omron?.priceCents).toBe(24_500);
      expect(omron?.stockQuantity).toBe(15);
      expect(omron?.category).toBe("Тонометры");
      expect(omron?.metadata).toEqual({ syncSource: "1C_ENTERPRISE" });

      const armed = dbRows.find((r) => r.sku === "MED-ARMED-FS913");
      expect(armed).toBeDefined();
      expect(armed?.name).toBe("Ходунки складные Armed FS913L");
      expect(armed?.brand).toBe("Armed");
      expect(armed?.priceCents).toBe(18_900);
      expect(armed?.stockQuantity).toBe(8);
      expect(armed?.category).toBe("Реабилитация");

      const bwell = dbRows.find((r) => r.sku === "MED-BWELL-PRO110");
      expect(bwell).toBeDefined();
      expect(bwell?.name).toBe("Ингалятор компрессорный B.Well PRO-110");
      expect(bwell?.brand).toBe("B.Well");
      expect(bwell?.priceCents).toBe(16_500);
      expect(bwell?.stockQuantity).toBe(12);
      expect(bwell?.category).toBe("Ингаляторы");
    });

    it("Test 2: Update existing items — updates prices and stock in PostgreSQL without row duplication", async () => {
      if (!token || !db) throw new Error("setup failed");
      const client = makeClient(token);

      const batchUpdate = [
        {
          sku: "MED-OMRON-M2",
          name: "Тонометр автоматический Omron M2 Basic (обновленный)",
          brand: "Omron Healthcare",
          priceCents: 26_000,
          stockQuantity: 20,
          category: "Тонометры",
        },
        {
          sku: "MED-ARMED-FS913",
          name: "Ходунки складные Armed FS913L",
          brand: "Armed",
          priceCents: 19_500,
          stockQuantity: 5,
          category: "Средства реабилитации",
        },
        {
          sku: "MED-BWELL-PRO110",
          name: "Ингалятор компрессорный B.Well PRO-110",
          brand: "B.Well Swiss",
          priceCents: 17_200,
          stockQuantity: 10,
          category: "Ингаляторы и небулайзеры",
        },
      ];

      const res = await client.pos.catalogSync({
        items: batchUpdate,
        syncSource: "1C_ENTERPRISE",
      });

      expect(res.processedCount).toBe(3);
      expect(res.createdCount).toBe(0);
      expect(res.updatedCount).toBe(3);
      expect(res.items).toHaveLength(3);

      // Проверка отсутствия дублирования строк в БД: ровно 3 записи
      const dbRowsUpdated = await db
        .select()
        .from(schema.posProduct)
        .where(
          inArray(schema.posProduct.sku, [
            "MED-OMRON-M2",
            "MED-ARMED-FS913",
            "MED-BWELL-PRO110",
          ]),
        );

      expect(dbRowsUpdated).toHaveLength(3);

      const omronUpdated = dbRowsUpdated.find((r) => r.sku === "MED-OMRON-M2");
      expect(omronUpdated?.priceCents).toBe(26_000);
      expect(omronUpdated?.stockQuantity).toBe(20);
      expect(omronUpdated?.brand).toBe("Omron Healthcare");
      expect(omronUpdated?.name).toBe(
        "Тонометр автоматический Omron M2 Basic (обновленный)",
      );

      const armedUpdated = dbRowsUpdated.find(
        (r) => r.sku === "MED-ARMED-FS913",
      );
      expect(armedUpdated?.priceCents).toBe(19_500);
      expect(armedUpdated?.stockQuantity).toBe(5);
      expect(armedUpdated?.category).toBe("Средства реабилитации");

      const bwellUpdated = dbRowsUpdated.find(
        (r) => r.sku === "MED-BWELL-PRO110",
      );
      expect(bwellUpdated?.priceCents).toBe(17_200);
      expect(bwellUpdated?.stockQuantity).toBe(10);
      expect(bwellUpdated?.brand).toBe("B.Well Swiss");
      expect(bwellUpdated?.category).toBe("Ингаляторы и небулайзеры");
    });

    it("Test 3: Mixed batch — simultaneously adds a new product and updates an existing one (createdCount=1, updatedCount=1)", async () => {
      if (!token || !db) throw new Error("setup failed");
      const client = makeClient(token);

      const mixedBatch = [
        {
          sku: "MED-OMRON-M2", // Существующий товар
          name: "Тонометр автоматический Omron M2 Basic (финальная ревизия)",
          brand: "Omron",
          priceCents: 27_000,
          stockQuantity: 25,
          category: "Тонометры",
        },
        {
          sku: "MED-MICROLIFE-BP", // Новый товар
          name: "Тонометр Microlife BP A2 Basic",
          brand: "Microlife",
          priceCents: 21_000,
          stockQuantity: 7,
          category: "Тонометры",
        },
      ];

      const res = await client.pos.catalogSync({
        items: mixedBatch,
        syncSource: "1C_ENTERPRISE",
      });

      expect(res.processedCount).toBe(2);
      expect(res.createdCount).toBe(1);
      expect(res.updatedCount).toBe(1);
      expect(res.items).toHaveLength(2);

      // Проверяем, что в базе теперь ровно 4 товара
      const allRows = await db
        .select()
        .from(schema.posProduct)
        .where(
          inArray(schema.posProduct.sku, [
            "MED-OMRON-M2",
            "MED-ARMED-FS913",
            "MED-BWELL-PRO110",
            "MED-MICROLIFE-BP",
          ]),
        );

      expect(allRows).toHaveLength(4);

      const omronFinal = allRows.find((r) => r.sku === "MED-OMRON-M2");
      expect(omronFinal?.priceCents).toBe(27_000);
      expect(omronFinal?.stockQuantity).toBe(25);
      expect(omronFinal?.name).toBe(
        "Тонометр автоматический Omron M2 Basic (финальная ревизия)",
      );

      const microlife = allRows.find((r) => r.sku === "MED-MICROLIFE-BP");
      expect(microlife).toBeDefined();
      expect(microlife?.name).toBe("Тонометр Microlife BP A2 Basic");
      expect(microlife?.brand).toBe("Microlife");
      expect(microlife?.priceCents).toBe(21_000);
      expect(microlife?.stockQuantity).toBe(7);
      expect(microlife?.category).toBe("Тонометры");
    });

    it("Test 4: Direct HTTP POST request to /api/v1/pos/catalog/sync with x-api-key header (standard 1C integration request)", async () => {
      if (!token || !db) throw new Error("setup failed");

      const httpBatch = [
        {
          sku: "MED-HTTP-TEST-1C",
          name: "Бандаж компрессионный 1С-Тест",
          brand: "Ortmann",
          priceCents: 12_000,
          stockQuantity: 20,
          category: "Ортопедия",
        },
      ];

      // Проверяем, что запрос без авторизации отклоняется
      const unauthorizedRes = await rawRequest(
        new Request("http://test.local/api/v1/pos/catalog/sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            items: httpBatch,
          }),
        }),
      );
      expect(unauthorizedRes.status).toBe(401);

      // Запрос с заголовком x-api-key (аутентификация кассы 1С)
      const res = await rawRequest(
        new Request("http://test.local/api/v1/pos/catalog/sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": token,
          },
          body: JSON.stringify({
            items: httpBatch,
            syncSource: "1C_ENTERPRISE_DIRECT_HTTP",
          }),
        }),
      );

      expect(res.status).toBe(200);
      const json = await res.json();

      expect(json.processedCount).toBe(1);
      expect(json.createdCount).toBe(1);
      expect(json.updatedCount).toBe(0);
      expect(json.items).toHaveLength(1);
      expect(json.items[0].sku).toBe("MED-HTTP-TEST-1C");
      expect(json.items[0].name).toBe("Бандаж компрессионный 1С-Тест");
      expect(json.items[0].brand).toBe("Ortmann");
      expect(json.items[0].priceCents).toBe(12_000);
      expect(json.items[0].stockQuantity).toBe(20);
      expect(json.items[0].category).toBe("Ортопедия");
      expect(json.syncedAt).toBeDefined();

      // Проверяем сохранение в PostgreSQL
      const [httpProductInDb] = await db
        .select()
        .from(schema.posProduct)
        .where(eq(schema.posProduct.sku, "MED-HTTP-TEST-1C"));

      expect(httpProductInDb).toBeDefined();
      expect(httpProductInDb?.name).toBe("Бандаж компрессионный 1С-Тест");
      expect(httpProductInDb?.brand).toBe("Ortmann");
      expect(httpProductInDb?.priceCents).toBe(12_000);
      expect(httpProductInDb?.stockQuantity).toBe(20);
      expect(httpProductInDb?.category).toBe("Ортопедия");
      expect(httpProductInDb?.metadata).toEqual({
        syncSource: "1C_ENTERPRISE_DIRECT_HTTP",
      });
    });

    it("Test 5: Batch with duplicate SKUs in payload — deduplicates gracefully and applies latest values", async () => {
      if (!token || !db) throw new Error("setup failed");
      const client = makeClient(token);

      const batchWithDuplicates = [
        {
          sku: "MED-DUP-BATCH-TEST",
          name: "Глюкометр Accu-Chek Instant (первая ревизия в батче)",
          brand: "Roche",
          priceCents: 9_500,
          stockQuantity: 10,
          category: "Диабетика",
        },
        {
          sku: "MED-DUP-BATCH-TEST",
          name: "Глюкометр Accu-Chek Instant (актуальная ревизия)",
          brand: "Roche Diabetes Care",
          priceCents: 10_200,
          stockQuantity: 14,
          category: "Глюкометры",
        },
      ];

      const res = await client.pos.catalogSync({
        items: batchWithDuplicates,
        syncSource: "1C_ENTERPRISE",
      });

      expect(res.processedCount).toBe(1);
      expect(res.createdCount).toBe(1);
      expect(res.updatedCount).toBe(0);
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.priceCents).toBe(10_200);
      expect(res.items[0]?.stockQuantity).toBe(14);
      expect(res.items[0]?.brand).toBe("Roche Diabetes Care");

      const [dupRow] = await db
        .select()
        .from(schema.posProduct)
        .where(eq(schema.posProduct.sku, "MED-DUP-BATCH-TEST"));

      expect(dupRow).toBeDefined();
      expect(dupRow?.priceCents).toBe(10_200);
      expect(dupRow?.stockQuantity).toBe(14);
      expect(dupRow?.name).toBe(
        "Глюкометр Accu-Chek Instant (актуальная ревизия)",
      );
    });
  },
);
