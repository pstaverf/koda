ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'text' NOT NULL;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "audio_key" text;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "audio_duration_ms" integer;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_kind_check') THEN
    ALTER TABLE "messages" ADD CONSTRAINT "messages_kind_check" CHECK ("kind" in ('text', 'voice'));
  END IF;
END $$;
