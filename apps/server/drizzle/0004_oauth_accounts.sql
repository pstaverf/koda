CREATE TABLE IF NOT EXISTS "oauth_accounts" (
  "provider" text NOT NULL,
  "provider_user_id" text NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "email" varchar(254),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "oauth_accounts_provider_check" CHECK ("provider" in ('google', 'telegram')),
  CONSTRAINT "oauth_accounts_provider_user_unique" UNIQUE ("provider", "provider_user_id")
);
CREATE INDEX IF NOT EXISTS "oauth_accounts_user_index" ON "oauth_accounts" ("user_id");
