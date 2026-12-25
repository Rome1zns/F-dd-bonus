CREATE TABLE IF NOT EXISTS "margin_group" (
	"code" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"multiplier_bps" integer NOT NULL,
	"is_exclusion" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "margin_group" ("code", "label", "description", "multiplier_bps", "is_exclusion", "sort_order")
VALUES
	('A', 'А — Высокомаржинальные', 'Высокомаржинальная медтехника и ортопедия (×1.0)', 10000, false, 1),
	('B', 'Б — Стандартные', 'Стандартный ассортимент (×0.7)', 7000, false, 2),
	('C', 'В — Низкомаржинальные', 'Низкомаржинальные товары и расходники (×0.4)', 4000, false, 3),
	('D', 'Г — Исключения', 'Уценённый товар и акционные позиции (×0.0, бонусы не начисляются)', 0, true, 4)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "pos_product" ADD COLUMN IF NOT EXISTS "margin_group" text DEFAULT 'A' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pos_product_margin_group_idx" ON "pos_product" ("margin_group");
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "min_earn_order_amount_cents" integer DEFAULT 1000 NOT NULL;
