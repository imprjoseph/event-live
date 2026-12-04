ALTER TABLE "draw_results" ADD COLUMN "rank" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "draw_results" ADD COLUMN "promoted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "draw_results" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "draw_results" ADD COLUMN "claimed_by" text;--> statement-breakpoint
ALTER TABLE "draws" ADD COLUMN "winner_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "draws" ADD COLUMN "backup_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "draws" ADD COLUMN "animation" text DEFAULT 'box' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "modules" jsonb DEFAULT '{"poll":true,"quiz":true,"draw":true,"desk":false}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "verified_by" text;--> statement-breakpoint
ALTER TABLE "prizes" ADD COLUMN "animation" text DEFAULT 'box' NOT NULL;--> statement-breakpoint
ALTER TABLE "prizes" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "draw_results_prize_participant_uq" ON "draw_results" USING btree ("prize_id","participant_id");--> statement-breakpoint
UPDATE "events" SET "modules" = '{"poll":true,"quiz":true,"draw":true,"desk":true}'::jsonb WHERE "mode" = 'gala';--> statement-breakpoint
UPDATE "events" SET "modules" = '{"poll":true,"quiz":true,"draw":false,"desk":false}'::jsonb WHERE "mode" = 'forum';--> statement-breakpoint
UPDATE "events" SET "modules" = '{"poll":false,"quiz":false,"draw":true,"desk":true}'::jsonb WHERE "mode" = 'fair';
