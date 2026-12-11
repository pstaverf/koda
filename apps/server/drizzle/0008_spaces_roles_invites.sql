ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "description" varchar(500);
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "icon_key" text;
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "banner_key" text;
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "is_public" boolean NOT NULL DEFAULT false;
ALTER TABLE "space_members" ADD COLUMN IF NOT EXISTS "role_id" uuid;
CREATE TABLE IF NOT EXISTS "space_roles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "space_id" uuid NOT NULL REFERENCES "spaces"("id") ON DELETE CASCADE,
  "name" varchar(32) NOT NULL,
  "color" varchar(16),
  "position" integer NOT NULL DEFAULT 0,
  "permissions" text NOT NULL DEFAULT '0',
  "is_everyone" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS "space_invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "space_id" uuid NOT NULL REFERENCES "spaces"("id") ON DELETE CASCADE,
  "code" varchar(32) NOT NULL UNIQUE,
  "creator_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "max_uses" integer,
  "uses" integer NOT NULL DEFAULT 0,
  "expires_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS "channel_overrides" (
  "channel_id" uuid NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "role_id" uuid REFERENCES "space_roles"("id") ON DELETE CASCADE,
  "user_id" uuid REFERENCES "users"("id") ON DELETE CASCADE,
  "allow" text NOT NULL DEFAULT '0',
  "deny" text NOT NULL DEFAULT '0',
  PRIMARY KEY ("channel_id", "role_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "space_roles_space_id_index" ON "space_roles" ("space_id");
CREATE INDEX IF NOT EXISTS "space_invites_space_id_index" ON "space_invites" ("space_id");