CREATE TABLE "api_token" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"staff_email" text NOT NULL,
	"device_name" text NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL,
	"last_used_date" timestamp(3) with time zone NOT NULL,
	"revoked_date" timestamp(3) with time zone,
	CONSTRAINT "api_token_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "device_code_miss" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_email" text NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_grant" (
	"id" text PRIMARY KEY NOT NULL,
	"device_code_hash" text NOT NULL,
	"user_code_hash" text NOT NULL,
	"device_name" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"staff_email" text,
	"created_date" timestamp(3) with time zone NOT NULL,
	"expires_date" timestamp(3) with time zone NOT NULL,
	"last_poll_date" timestamp(3) with time zone,
	CONSTRAINT "device_grant_device_code_hash_unique" UNIQUE("device_code_hash"),
	CONSTRAINT "device_grant_user_code_hash_unique" UNIQUE("user_code_hash")
);
--> statement-breakpoint
CREATE TABLE "filament_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL,
	"material_id" text NOT NULL,
	"milligrams" integer NOT NULL,
	"account" text NOT NULL,
	"reason" text NOT NULL,
	"print_request_id" text,
	"staff_email" text,
	"job_id" text,
	"print_id" text,
	"purchase_cents_per_kg" integer NOT NULL,
	"outbox_id" bigint,
	"actor" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_filament_price" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"kind" text NOT NULL,
	"cents_per_kg" integer NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL,
	"actor_email" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_filament_product" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor" text NOT NULL,
	"material_type" text NOT NULL,
	"base_type" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_job" (
	"id" text PRIMARY KEY NOT NULL,
	"plate_id" text NOT NULL,
	"copy_number" integer NOT NULL,
	"reprint_of_job_id" text,
	"manual_hold" boolean DEFAULT false NOT NULL,
	"print_id" text,
	"printer_id" text,
	"printer_name" text,
	"started_date" timestamp(3) with time zone,
	"ended_date" timestamp(3) with time zone,
	"outcome" text,
	"outcome_source" text,
	"outcome_actor" text,
	"outcome_text" text,
	"percent" integer,
	"created_date" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "print_job_outcome_check" CHECK (("print_job"."outcome" is null) = ("print_job"."ended_date" is null))
);
--> statement-breakpoint
CREATE TABLE "print_job_stop" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "print_job_stop_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"job_id" text NOT NULL,
	"stop_reason" text NOT NULL,
	"after_stop" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "print_job_use" (
	"job_id" text NOT NULL,
	"print_id" text NOT NULL,
	"filament_index" integer NOT NULL,
	"material_id" text NOT NULL,
	"milligrams" integer NOT NULL,
	"source" text NOT NULL,
	"observed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "print_job_use_job_id_print_id_filament_index_pk" PRIMARY KEY("job_id","print_id","filament_index")
);
--> statement-breakpoint
CREATE TABLE "print_plate" (
	"id" text PRIMARY KEY NOT NULL,
	"plate_file_id" text NOT NULL,
	"plate_index" integer NOT NULL,
	"name" text NOT NULL,
	"print_request_id" text,
	"owner_email" text,
	"copies" integer NOT NULL,
	"planned_seconds" integer NOT NULL,
	"brim" boolean NOT NULL,
	"options" jsonb NOT NULL,
	"quote_version" integer,
	"submission_id" text NOT NULL,
	"actor_email" text NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "print_plate_owner_check" CHECK (("print_plate"."print_request_id" is null) <> ("print_plate"."owner_email" is null))
);
--> statement-breakpoint
CREATE TABLE "print_plate_filament" (
	"plate_id" text NOT NULL,
	"filament_index" integer NOT NULL,
	"material_id" text NOT NULL,
	"selected_by_email" text,
	"milligrams" integer NOT NULL,
	"sale_cents_per_kg" integer NOT NULL,
	"purchase_cents_per_kg" integer NOT NULL,
	CONSTRAINT "print_plate_filament_plate_id_filament_index_pk" PRIMARY KEY("plate_id","filament_index")
);
--> statement-breakpoint
CREATE TABLE "print_plate_file" (
	"id" text PRIMARY KEY NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"file_name" text NOT NULL,
	"printer_model" text NOT NULL,
	"nozzle" text NOT NULL,
	"plates" jsonb NOT NULL,
	"actor_email" text NOT NULL,
	"created_date" timestamp(3) with time zone NOT NULL,
	"deleted_date" timestamp(3) with time zone,
	CONSTRAINT "print_plate_file_sha256_unique" UNIQUE("sha256")
);
--> statement-breakpoint
CREATE TABLE "print_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"printer_model" text NOT NULL,
	"material_id" text,
	"parent_name" text NOT NULL,
	"settings" jsonb NOT NULL,
	"updated_date" timestamp(3) with time zone NOT NULL,
	"actor_email" text NOT NULL,
	CONSTRAINT "print_profile_name_unique" UNIQUE("name"),
	CONSTRAINT "print_profile_material_check" CHECK (("print_profile"."material_id" is not null) = ("print_profile"."kind" = 'filament'))
);
--> statement-breakpoint
CREATE TABLE "print_project_file" (
	"id" text PRIMARY KEY NOT NULL,
	"print_request_id" text NOT NULL,
	"printer_model" text NOT NULL,
	"name" text NOT NULL,
	"file_key" text NOT NULL,
	"version" integer NOT NULL,
	"actor_email" text,
	"created_date" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_print_budget" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_email" text NOT NULL,
	"kind" text NOT NULL,
	"limit_cents" integer,
	"created_date" timestamp(3) with time zone NOT NULL,
	"actor_email" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "staff_print_budget_limit_check" CHECK ("staff_print_budget"."limit_cents" is null or "staff_print_budget"."kind" = 'limit')
);
--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "quote_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "release_started_at" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "print_material" ADD COLUMN "product_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "print_filament_product_name_idx" ON "print_filament_product" USING btree ("vendor","material_type");--> statement-breakpoint
-- An earlier Orion does not write product_id, and it runs again after a rollback.
CREATE FUNCTION "public"."set_print_material_product"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "public"."print_filament_product" ("id", "vendor", "material_type", "base_type")
	SELECT gen_random_uuid()::text, NEW."vendor", NEW."material_type", CASE
		WHEN NEW."material_type" ~* 'PETG' THEN 'PETG'
		WHEN NEW."material_type" ~* 'TPU' THEN 'TPU'
		WHEN NEW."material_type" ~* 'ASA' THEN 'ASA'
		WHEN NEW."material_type" ~* 'PLA' THEN 'PLA'
		ELSE NEW."material_type"
	END
	ON CONFLICT DO NOTHING;
	SELECT "id" INTO NEW."product_id" FROM "public"."print_filament_product"
	WHERE "vendor" = NEW."vendor" AND "material_type" = NEW."material_type";
	RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "print_material_product" BEFORE INSERT OR UPDATE OF "vendor", "material_type" ON "print_material"
FOR EACH ROW EXECUTE FUNCTION "public"."set_print_material_product"();--> statement-breakpoint
UPDATE "print_material" SET "vendor" = "vendor";--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "product_id" SET NOT NULL;--> statement-breakpoint
INSERT INTO "print_filament_price" ("id", "product_id", "kind", "cents_per_kg", "created_date", "actor_email")
SELECT gen_random_uuid()::text, "product"."id", "price"."kind", "price"."cents_per_kg", now(), 'system'
FROM "print_filament_product" AS "product"
JOIN (VALUES
	('PLA', 'sale', 4000), ('PLA', 'purchase', 1100),
	('PETG', 'sale', 4000), ('PETG', 'purchase', 1100),
	('TPU', 'sale', 8000), ('TPU', 'purchase', 2000),
	('ASA', 'sale', 6500), ('ASA', 'purchase', 1900)
) AS "price" ("base_type", "kind", "cents_per_kg") ON "price"."base_type" = "product"."base_type";--> statement-breakpoint
ALTER TABLE "print_request" ADD COLUMN "additional_fee" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "print_request" ADD COLUMN "hold_for_payment" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "filament_ledger" ADD CONSTRAINT "filament_ledger_material_id_print_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."print_material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filament_ledger" ADD CONSTRAINT "filament_ledger_print_request_id_print_request_id_fk" FOREIGN KEY ("print_request_id") REFERENCES "public"."print_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filament_ledger" ADD CONSTRAINT "filament_ledger_job_id_print_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."print_job"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_filament_price" ADD CONSTRAINT "print_filament_price_product_id_print_filament_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."print_filament_product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_plate_id_print_plate_id_fk" FOREIGN KEY ("plate_id") REFERENCES "public"."print_plate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_reprint_of_job_id_fk" FOREIGN KEY ("reprint_of_job_id") REFERENCES "public"."print_job"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job_stop" ADD CONSTRAINT "print_job_stop_job_id_print_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."print_job"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job_use" ADD CONSTRAINT "print_job_use_job_id_print_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."print_job"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_job_use" ADD CONSTRAINT "print_job_use_material_id_print_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."print_material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_plate" ADD CONSTRAINT "print_plate_plate_file_id_print_plate_file_id_fk" FOREIGN KEY ("plate_file_id") REFERENCES "public"."print_plate_file"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_plate" ADD CONSTRAINT "print_plate_print_request_id_print_request_id_fk" FOREIGN KEY ("print_request_id") REFERENCES "public"."print_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_plate_filament" ADD CONSTRAINT "print_plate_filament_plate_id_print_plate_id_fk" FOREIGN KEY ("plate_id") REFERENCES "public"."print_plate"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_plate_filament" ADD CONSTRAINT "print_plate_filament_material_id_print_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."print_material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_profile" ADD CONSTRAINT "print_profile_material_id_print_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."print_material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_project_file" ADD CONSTRAINT "print_project_file_print_request_id_print_request_id_fk" FOREIGN KEY ("print_request_id") REFERENCES "public"."print_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_code_miss_staff_idx" ON "device_code_miss" USING btree ("staff_email","created_date");--> statement-breakpoint
CREATE INDEX "filament_ledger_job_idx" ON "filament_ledger" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "filament_ledger_print_idx" ON "filament_ledger" USING btree ("print_id");--> statement-breakpoint
CREATE INDEX "filament_ledger_staff_idx" ON "filament_ledger" USING btree ("staff_email","created_date");--> statement-breakpoint
CREATE INDEX "print_filament_price_product_idx" ON "print_filament_price" USING btree ("product_id","kind","created_date");--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_reprint_idx" ON "print_job" USING btree ("reprint_of_job_id");--> statement-breakpoint
CREATE INDEX "print_job_plate_idx" ON "print_job" USING btree ("plate_id");--> statement-breakpoint
CREATE INDEX "print_job_ended_idx" ON "print_job" USING btree ("ended_date");--> statement-breakpoint
CREATE INDEX "print_job_stop_job_idx" ON "print_job_stop" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "print_plate_submission_idx" ON "print_plate" USING btree ("submission_id","plate_index");--> statement-breakpoint
CREATE INDEX "print_plate_request_idx" ON "print_plate" USING btree ("print_request_id");--> statement-breakpoint
CREATE INDEX "print_plate_owner_idx" ON "print_plate" USING btree ("owner_email");--> statement-breakpoint
CREATE INDEX "print_plate_file_idx" ON "print_plate" USING btree ("plate_file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "print_profile_material_idx" ON "print_profile" USING btree ("material_id","printer_model");--> statement-breakpoint
CREATE UNIQUE INDEX "print_profile_model_idx" ON "print_profile" USING btree ("kind","printer_model") WHERE "print_profile"."material_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "print_project_file_version_idx" ON "print_project_file" USING btree ("print_request_id","printer_model","version");--> statement-breakpoint
CREATE INDEX "staff_print_budget_staff_idx" ON "staff_print_budget" USING btree ("staff_email","created_date");--> statement-breakpoint
ALTER TABLE "print_material" ADD CONSTRAINT "print_material_product_id_print_filament_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."print_filament_product"("id") ON DELETE no action ON UPDATE no action;