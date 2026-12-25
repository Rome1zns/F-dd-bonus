ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "budget_warning_threshold_bps" integer DEFAULT 250 NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "budget_critical_threshold_bps" integer DEFAULT 300 NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "last_budget_alert_level" text DEFAULT 'NONE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "last_budget_alert_date" text;
--> statement-breakpoint
ALTER TABLE "loyalty_transaction" ADD COLUMN IF NOT EXISTS "expiry_warned_at" timestamp with time zone;
