import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const MARGIN_GROUP_CODES = ["A", "B", "C", "D"] as const;
export type MarginGroupCode = (typeof MARGIN_GROUP_CODES)[number];

export const marginGroup = pgTable("margin_group", {
  /** Код маржинальной группы: 'A' (А), 'B' (Б), 'C' (В), 'D' (Г). */
  code: text("code").primaryKey().$type<MarginGroupCode>(),
  label: text("label").notNull(),
  description: text("description"),
  /** Множитель начисления бонусов в базисных пунктах (10000 = ×1.0, 7000 = ×0.7, 4000 = ×0.4, 0 = ×0.0). */
  multiplierBps: integer("multiplier_bps").notNull(),
  isExclusion: boolean("is_exclusion").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type InsertMarginGroup = typeof marginGroup.$inferInsert;
export type SelectMarginGroup = typeof marginGroup.$inferSelect;
