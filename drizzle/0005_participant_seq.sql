ALTER TABLE "participants" ADD COLUMN "seq" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "participants_event_seq_uq" ON "participants" USING btree ("event_id","seq");--> statement-breakpoint
UPDATE "participants" p SET "seq" = s.n FROM (
  SELECT "id", row_number() OVER (PARTITION BY "event_id" ORDER BY "checked_in_at", "id") AS n FROM "participants"
) s WHERE p."id" = s."id" AND p."seq" IS NULL;
