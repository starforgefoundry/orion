CREATE TABLE "hours_exception" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"periods" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_areas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_email" text,
	"created_date" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "semester" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shift_change" (
	"id" text PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"weekly_shift_id" text,
	"staff_email" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"is_removed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_shift" (
	"id" text PRIMARY KEY NOT NULL,
	"semester_id" text NOT NULL,
	"staff_email" text NOT NULL,
	"weekday" integer NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"from_date" text NOT NULL,
	"until_date" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "car_bay_closure" ADD COLUMN "hours_exception_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "hours_exception" ADD CONSTRAINT "hours_exception_created_by_email_user_email_fk" FOREIGN KEY ("created_by_email") REFERENCES "public"."user"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_change" ADD CONSTRAINT "shift_change_weekly_shift_id_weekly_shift_id_fk" FOREIGN KEY ("weekly_shift_id") REFERENCES "public"."weekly_shift"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_change" ADD CONSTRAINT "shift_change_staff_email_user_email_fk" FOREIGN KEY ("staff_email") REFERENCES "public"."user"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_shift" ADD CONSTRAINT "weekly_shift_semester_id_semester_id_fk" FOREIGN KEY ("semester_id") REFERENCES "public"."semester"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_shift" ADD CONSTRAINT "weekly_shift_staff_email_user_email_fk" FOREIGN KEY ("staff_email") REFERENCES "public"."user"("email") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hours_exception_dates_idx" ON "hours_exception" USING btree ("start_date","end_date");--> statement-breakpoint
CREATE INDEX "shift_change_date_idx" ON "shift_change" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_change_weekly_date_idx" ON "shift_change" USING btree ("weekly_shift_id","date") WHERE "shift_change"."weekly_shift_id" is not null;--> statement-breakpoint
CREATE INDEX "weekly_shift_semester_idx" ON "weekly_shift" USING btree ("semester_id");--> statement-breakpoint
ALTER TABLE "car_bay_closure" ADD CONSTRAINT "car_bay_closure_hours_exception_id_hours_exception_id_fk" FOREIGN KEY ("hours_exception_id") REFERENCES "public"."hours_exception"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "car_bay_closure_hours_exception_idx" ON "car_bay_closure" USING btree ("hours_exception_id");--> statement-breakpoint
INSERT INTO "settings" ("key", "value")
SELECT 'spaceHours', jsonb_build_object(
	'MON', "weekday", 'TUE', "weekday", 'WED', "weekday", 'THU', "weekday", 'FRI', "weekday",
	'SAT', "weekend", 'SUN', "weekend")
FROM (
	SELECT
		jsonb_build_array(jsonb_build_object(
			'start', lpad(coalesce("value"->>'weekdayOpenHour', '16'), 2, '0') || ':00',
			'end', lpad(coalesce("value"->>'weekdayCloseHour', '21'), 2, '0') || ':00')) AS "weekday",
		jsonb_build_array(jsonb_build_object(
			'start', lpad(coalesce("value"->>'weekendOpenHour', '12'), 2, '0') || ':00',
			'end', lpad(coalesce("value"->>'weekendCloseHour', '21'), 2, '0') || ':00')) AS "weekend"
	FROM "settings" WHERE "key" = 'carBayPolicy'
) AS "policy"
ON CONFLICT ("key") DO NOTHING;
