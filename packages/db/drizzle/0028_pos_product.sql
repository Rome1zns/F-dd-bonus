CREATE TABLE IF NOT EXISTS "pos_product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"stock_quantity" integer DEFAULT 0 NOT NULL,
	"category" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_product_sku_unique" UNIQUE("sku")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pos_product_brand_idx" ON "pos_product" USING btree ("brand");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pos_product_name_idx" ON "pos_product" USING btree ("name");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pos_product_sku_unique_idx" ON "pos_product" USING btree ("sku") WHERE "deleted_at" IS NULL;
