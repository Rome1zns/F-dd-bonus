CREATE TABLE IF NOT EXISTS "loyalty_bonus_allocation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"earn_transaction_id" uuid NOT NULL,
	"consuming_transaction_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loyalty_bonus_allocation" ADD CONSTRAINT "loyalty_bonus_allocation_member_id_loyalty_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."loyalty_member"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loyalty_bonus_allocation" ADD CONSTRAINT "loyalty_bonus_allocation_earn_transaction_id_loyalty_transaction_id_fk" FOREIGN KEY ("earn_transaction_id") REFERENCES "public"."loyalty_transaction"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "loyalty_bonus_allocation" ADD CONSTRAINT "loyalty_bonus_allocation_consuming_transaction_id_loyalty_transaction_id_fk" FOREIGN KEY ("consuming_transaction_id") REFERENCES "public"."loyalty_transaction"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_bonus_allocation_member_id_idx" ON "loyalty_bonus_allocation" ("member_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_bonus_allocation_earn_transaction_id_idx" ON "loyalty_bonus_allocation" ("earn_transaction_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_bonus_allocation_consuming_transaction_id_idx" ON "loyalty_bonus_allocation" ("consuming_transaction_id");
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "bonus_ttl_days" integer DEFAULT 180 NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD COLUMN IF NOT EXISTS "max_redemption_percent_bps" integer DEFAULT 1500 NOT NULL;
