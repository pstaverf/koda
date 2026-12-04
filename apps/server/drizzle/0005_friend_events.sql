DO $$ BEGIN
  CREATE TYPE "friend_event_type" AS ENUM ('requested', 'accepted', 'declined', 'cancelled', 'removed');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "friend_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "target_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" "friend_event_type" NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "friend_events_not_self_check" CHECK ("actor_id" <> "target_id")
);
CREATE INDEX IF NOT EXISTS "friend_events_actor_created_index" ON "friend_events" ("actor_id", "created_at");
CREATE INDEX IF NOT EXISTS "friend_events_target_created_index" ON "friend_events" ("target_id", "created_at");
