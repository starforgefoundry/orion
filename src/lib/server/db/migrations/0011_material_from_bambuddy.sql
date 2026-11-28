UPDATE "print_material" SET
	"archived" = true,
	"available" = false,
	"color_name" = "name",
	"vendor" = coalesce("vendor", 'Unknown'),
	"material_type" = coalesce("material_type", 'Unknown'),
	"color_hex" = coalesce("color_hex", '#808080'),
	"filament_id" = coalesce("filament_id", '')
WHERE "filament_id" IS NULL
	OR "vendor" IS NULL
	OR "material_type" IS NULL
	OR "color_name" IS NULL
	OR "color_hex" IS NULL;--> statement-breakpoint
UPDATE "print_material" SET "archived" = true, "available" = false
WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", row_number() OVER (
			PARTITION BY "vendor", "material_type", "color_name"
			ORDER BY "tag_id" IS NULL, "id"
		) AS "rank"
		FROM "print_material"
		WHERE "archived" = false
	) AS "ranked"
	WHERE "rank" > 1
);--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "filament_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "vendor" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "material_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "color_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "print_material" ALTER COLUMN "color_hex" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "print_material_active_filament_idx" ON "print_material" USING btree ("vendor","material_type","color_name") WHERE "print_material"."archived" = false;--> statement-breakpoint
ALTER TABLE "print_material" DROP COLUMN "name";