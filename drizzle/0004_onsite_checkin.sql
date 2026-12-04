ALTER TABLE "events" ADD COLUMN "onsite_code" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "onsite_rotating" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "events" SET "onsite_code" = lpad(floor(random() * 10000)::int::text, 4, '0') WHERE "onsite_code" IS NULL;--> statement-breakpoint
UPDATE "events" SET "modules" = "modules" || jsonb_build_object('onsite', "mode" = 'forum') WHERE NOT ("modules" ? 'onsite');
