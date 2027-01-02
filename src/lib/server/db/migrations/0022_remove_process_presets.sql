DELETE FROM "print_profile" WHERE "kind" = 'process';--> statement-breakpoint
ALTER TABLE "print_plate" DROP COLUMN "brim";
