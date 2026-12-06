ALTER TABLE "events" ADD COLUMN "retention_days" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "anonymized_at" timestamp with time zone;