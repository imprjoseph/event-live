CREATE TABLE "registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"identity_hash" text NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text NOT NULL,
	"participant_id" uuid,
	"reminder_sent_at" timestamp with time zone,
	"reminder_claimed_at" timestamp with time zone,
	"reminder_error" text,
	"reminder_via" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reg_token" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reg_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reminder_schedule" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reminder_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reminder_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "registrations_event_identity_uq" ON "registrations" USING btree ("event_id","identity_hash");--> statement-breakpoint
CREATE INDEX "registrations_participant_idx" ON "registrations" USING btree ("participant_id");--> statement-breakpoint
-- 報名資料含個資：同樣啟用 RLS、不開放給 anon / authenticated
ALTER TABLE "registrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "registrations" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "registrations" FROM authenticated;
  END IF;
END $$;--> statement-breakpoint
UPDATE "events" SET "modules" = "modules" || jsonb_build_object('reg', "mode" = 'forum') WHERE NOT ("modules" ? 'reg');
--> statement-breakpoint
UPDATE "events" SET "reg_token" = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') WHERE "reg_token" IS NULL;
