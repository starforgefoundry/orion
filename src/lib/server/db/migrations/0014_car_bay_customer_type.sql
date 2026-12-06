ALTER TABLE "car_bay_booking" ADD COLUMN "customer_type" text;--> statement-breakpoint
UPDATE "car_bay_booking" SET "customer_type" = CASE WHEN "is_member" THEN 'member' ELSE 'non_member' END;--> statement-breakpoint
ALTER TABLE "car_bay_booking" ALTER COLUMN "customer_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "car_bay_booking" DROP COLUMN "is_member";
