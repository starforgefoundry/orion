ALTER TABLE "payment" ADD COLUMN "charge_key" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "charge_started_at" timestamp(3) with time zone;