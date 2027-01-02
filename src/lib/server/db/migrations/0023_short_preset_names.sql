UPDATE "print_profile" SET "name" = regexp_replace("name", '^Bambu Lab ', 'Bambu ') WHERE "kind" = 'filament';
