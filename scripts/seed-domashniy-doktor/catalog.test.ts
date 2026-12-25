import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  CATALOG,
  unitPriceMinor,
  validateCatalogIntegrity,
  type CatalogItem,
  type CategoryDef,
} from "./catalog.ts";

describe("Каталог медтехники центра «Домашний доктор» (catalog.ts)", () => {
  describe("1. Целостность каталога", () => {
    it("функция validateCatalogIntegrity() выполняется успешно без ошибок", () => {
      expect(() => validateCatalogIntegrity()).not.toThrow();
    });
  });

  describe("2. Категории каталога (CATEGORIES)", () => {
    it("содержит ровно 10 категорий", () => {
      expect(CATEGORIES).toHaveLength(10);
    });

    it("ставки кешбэка всех категорий находятся в диапазоне от 3% до 7% (0.03 - 0.07)", () => {
      for (const category of CATEGORIES) {
        expect(category.cashbackRate).toBeGreaterThanOrEqual(0.03);
        expect(category.cashbackRate).toBeLessThanOrEqual(0.07);
      }
    });

    it("все collectionId категорий уникальны и не пусты", () => {
      const collectionIds = CATEGORIES.map((c) => c.collectionId);
      const uniqueIds = new Set(collectionIds);
      expect(uniqueIds.size).toBe(CATEGORIES.length);

      for (const id of collectionIds) {
        expect(id.trim().length).toBeGreaterThan(0);
      }
    });

    it("все названия категорий не пусты", () => {
      for (const category of CATEGORIES) {
        expect(category.name.trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe("3. Артикулы и позиции каталога (CATALOG)", () => {
    it("содержит ровно 79 артикулов", () => {
      expect(CATALOG).toHaveLength(79);
    });

    it("артикулы строго последовательны от DD-001 до DD-079 без пропусков", () => {
      const expectedSkus = Array.from({ length: 79 }, (_, idx) => {
        const num = String(idx + 1).padStart(3, "0");
        return `DD-${num}`;
      });

      const actualSkus = CATALOG.map((item) => item.sku);
      expect(actualSkus).toEqual(expectedSkus);
    });

    it("каждая позиция каталога привязана к существующей категории с совпадающими именем и ставкой кешбэка", () => {
      const categoryMap = new Map<string, CategoryDef>(
        CATEGORIES.map((c) => [c.collectionId, c]),
      );

      for (const item of CATALOG) {
        const category = categoryMap.get(item.collectionId);
        expect(category).toBeDefined();
        expect(item.categoryName).toBe(category!.name);
        expect(item.cashbackRate).toBe(category!.cashbackRate);
      }
    });

    it("все товары имеют непустые названия", () => {
      for (const item of CATALOG) {
        expect(item.name.trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe("4. Проверка брендов производителей медтехники", () => {
    const requiredBrands = [
      "Omron",
      "B.Well",
      "Armed",
      "Accu-Chek",
      "Barry",
      "Ortonica",
      "Еламед",
      "Hartmann",
      "Coloplast",
    ];

    it.each(requiredBrands)("каталог содержит продукцию бренда '%s'", (brandName) => {
      const brandItems = CATALOG.filter((item) => item.brand === brandName);
      expect(brandItems.length).toBeGreaterThan(0);
    });

    it("у каждого товара указан непустой бренд", () => {
      for (const item of CATALOG) {
        expect(item.brand.trim().length).toBeGreaterThan(0);
      }
    });

    it("каталог содержит разнообразие брендов (более 30 различных производителей)", () => {
      const uniqueBrands = new Set(CATALOG.map((item) => item.brand));
      expect(uniqueBrands.size).toBeGreaterThan(30);
    });
  });

  describe("5. Проверка валют и цен (KZT и RUB)", () => {
    it("все товары имеют цену в тенге больше нуля (priceMajorKzt > 0)", () => {
      for (const item of CATALOG) {
        expect(item.priceMajorKzt).toBeGreaterThan(0);
      }
    });

    it("все товары имеют цену в рублях больше нуля (priceMajorRub > 0)", () => {
      for (const item of CATALOG) {
        expect(item.priceMajorRub).toBeGreaterThan(0);
      }
    });

    it("unitPriceMinor(item, 'KZT') возвращает корректное целое число тиынов (Math.round(priceMajorKzt * 100))", () => {
      for (const item of CATALOG) {
        const minorKzt = unitPriceMinor(item, "KZT");
        const expectedMinor = Math.round(item.priceMajorKzt * 100);

        expect(minorKzt).toBe(expectedMinor);
        expect(Number.isInteger(minorKzt)).toBe(true);
        expect(minorKzt).toBeGreaterThan(0);
      }
    });

    it("unitPriceMinor(item, 'RUB') возвращает корректное целое число копеек (Math.round(priceMajorRub * 100))", () => {
      for (const item of CATALOG) {
        const minorRub = unitPriceMinor(item, "RUB");
        const expectedMinor = Math.round(item.priceMajorRub * 100);

        expect(minorRub).toBe(expectedMinor);
        expect(Number.isInteger(minorRub)).toBe(true);
        expect(minorRub).toBeGreaterThan(0);
      }
    });
  });

  describe("6. Проверка уникальности SKU и productId", () => {
    it("все SKU уникальны и их количество равно 79", () => {
      const skus = CATALOG.map((item) => item.sku);
      const uniqueSkus = new Set(skus);
      expect(uniqueSkus.size).toBe(79);
    });

    it("все productId уникальны и их количество равно 79", () => {
      const productIds = CATALOG.map((item) => item.productId);
      const uniqueProductIds = new Set(productIds);
      expect(uniqueProductIds.size).toBe(79);
    });

    it("каждый productId соответствует формату 'prod_' + sku в нижнем регистре", () => {
      for (const item of CATALOG) {
        expect(item.productId).toBe(`prod_${item.sku.toLowerCase()}`);
      }
    });
  });
});
