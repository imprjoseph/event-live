CREATE TABLE "realtime_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"msg" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "realtime_outbox" ADD CONSTRAINT "realtime_outbox_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "realtime_outbox_event_idx" ON "realtime_outbox" USING btree ("event_id","id");--> statement-breakpoint
-- 與 0001 相同原則：新資料表也啟用 RLS、不開放給 anon / authenticated
ALTER TABLE "realtime_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "realtime_outbox" FROM anon;
    REVOKE ALL ON SEQUENCE "realtime_outbox_id_seq" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "realtime_outbox" FROM authenticated;
    REVOKE ALL ON SEQUENCE "realtime_outbox_id_seq" FROM authenticated;
  END IF;
END $$;
