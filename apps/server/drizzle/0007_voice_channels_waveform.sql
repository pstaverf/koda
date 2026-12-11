ALTER TYPE "conversation_kind" ADD VALUE IF NOT EXISTS 'voice';
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "audio_waveform" jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS "message_reactions_message_user_emoji_unique" ON "message_reactions" ("message_id", "user_id", "emoji");