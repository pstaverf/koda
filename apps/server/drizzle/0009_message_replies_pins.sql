ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "reply_to_message_id" uuid REFERENCES "messages"("id") ON DELETE SET NULL;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "pinned_at" timestamptz;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "edited_history" jsonb;