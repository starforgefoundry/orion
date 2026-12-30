CREATE TABLE "autoplate_job" (
	"print_request_id" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"stage" text DEFAULT 'sending' NOT NULL,
	"started_date" timestamp(3) with time zone NOT NULL,
	"job_id" text,
	"notify_staff" boolean NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"projects" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "autoplate_job" ADD CONSTRAINT "autoplate_job_print_request_id_print_request_id_fk" FOREIGN KEY ("print_request_id") REFERENCES "public"."print_request"("id") ON DELETE no action ON UPDATE no action;