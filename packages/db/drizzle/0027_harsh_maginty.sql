CREATE TABLE "pos_shift_reconciliation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_number" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"total_sales_cents" integer DEFAULT 0 NOT NULL,
	"total_discount_points_cents" integer DEFAULT 0 NOT NULL,
	"total_earned_points_cents" integer DEFAULT 0 NOT NULL,
	"receipts_count" integer DEFAULT 0 NOT NULL,
	"one_c_discount_cents" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "loyalty_member" ADD COLUMN "is_frozen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "pos_shift_reconciliation_shift_number_idx" ON "pos_shift_reconciliation" USING btree ("shift_number");--> statement-breakpoint
CREATE INDEX "pos_shift_reconciliation_closed_at_idx" ON "pos_shift_reconciliation" USING btree ("closed_at");--> statement-breakpoint
CREATE INDEX "pos_shift_reconciliation_status_idx" ON "pos_shift_reconciliation" USING btree ("status");--> statement-breakpoint
CREATE INDEX "customer_phone_idx" ON "customer" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "loyalty_member_is_frozen_idx" ON "loyalty_member" USING btree ("is_frozen");