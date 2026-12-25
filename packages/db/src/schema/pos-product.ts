import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const posProduct = pgTable(
  "pos_product",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    priceCents: integer("price_cents").notNull().default(0),
    stockQuantity: integer("stock_quantity").notNull().default(0),
    category: text("category"),
    marginGroup: text("margin_group").notNull().default("A"),
    /** Себестоимость товара в тенге (копейках тенге) из 1С. null — себестоимость неизвестна. */
    costCents: integer("cost_cents"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("pos_product_sku_unique").on(t.sku),
    uniqueIndex("pos_product_sku_unique_idx")
      .on(t.sku)
      .where(sql`${t.deletedAt} IS NULL`),
    index("pos_product_brand_idx").on(t.brand),
    index("pos_product_name_idx").on(t.name),
    index("pos_product_margin_group_idx").on(t.marginGroup),
  ],
);

export type InsertPosProduct = typeof posProduct.$inferInsert;
export type SelectPosProduct = typeof posProduct.$inferSelect;
