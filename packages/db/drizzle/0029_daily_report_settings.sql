ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "daily_report_enabled" boolean DEFAULT true NOT NULL, ADD COLUMN IF NOT EXISTS "owner_phone" text;
