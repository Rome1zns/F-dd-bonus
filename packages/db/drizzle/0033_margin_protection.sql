ALTER TABLE "pos_product" ADD COLUMN IF NOT EXISTS "cost_cents" integer;
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "min_margin_percent_bps" integer DEFAULT 1000 NOT NULL;
