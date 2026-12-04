ALTER TABLE "booths" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "booths_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "booths_event_idx" ON "booths" USING btree ("event_id");--> statement-breakpoint
UPDATE "events" SET "booths_enabled" = true WHERE "mode" = 'fair';
