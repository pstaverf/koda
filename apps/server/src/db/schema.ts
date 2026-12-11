import type { BannerStyle } from "@koda/shared/profile";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";

export const audienceEnum = pgEnum("audience", ["all", "friends", "nobody"]);
export const friendRequestsAudienceEnum = pgEnum("friend_requests_audience", ["all", "nobody"]);
export const lastSeenFormatEnum = pgEnum("last_seen_format", ["exact", "recent"]);
export const friendshipStatusEnum = pgEnum("friendship_status", ["pending", "accepted"]);
export const friendEventTypeEnum = pgEnum("friend_event_type", [
  "requested",
  "accepted",
  "declined",
  "cancelled",
  "removed"
]);
export const conversationKindEnum = pgEnum("conversation_kind", ["channel", "dm", "voice"]);
export const spaceRoleEnum = pgEnum("space_role", ["owner", "member", "admin"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    publicId: varchar("public_id", { length: 10 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 32 }),
    bio: varchar("bio", { length: 200 }),
    avatarKey: text("avatar_key"),
    bannerKey: text("banner_key"),
    bannerStyle: jsonb("banner_style").$type<BannerStyle>(),
    isAdmin: boolean("is_admin").notNull().default(false),
    totpSecret: text("totp_secret"),
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true })
  },
  (table) => [
    uniqueIndex("users_public_id_unique").on(table.publicId),
    uniqueIndex("users_email_unique").on(table.email)
  ]
);

export const oauthAccounts = pgTable(
  "oauth_accounts",
  {
    provider: text("provider").notNull(),
    providerUserId: text("provider_user_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 254 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("oauth_accounts_provider_user_unique").on(table.provider, table.providerUserId),
    index("oauth_accounts_user_index").on(table.userId)
  ]
);

export const privacySettings = pgTable("privacy_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastSeenAudience: audienceEnum("last_seen_audience").notNull().default("friends"),
  lastSeenFormat: lastSeenFormatEnum("last_seen_format").notNull().default("recent"),
  lastSeenReciprocal: boolean("last_seen_reciprocal").notNull().default(true),
  friendRequestsAudience: friendRequestsAudienceEnum("friend_requests_audience").notNull().default("all"),
  bioAudience: audienceEnum("bio_audience").notNull().default("all"),
  bannerAudience: audienceEnum("banner_audience").notNull().default("all")
});

export const friendships = pgTable(
  "friendships",
  {
    userA: uuid("user_a")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userB: uuid("user_b")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: friendshipStatusEnum("status").notNull().default("pending"),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("friendships_pair_unique").on(table.userA, table.userB),
    index("friendships_user_b_index").on(table.userB),
    check("friendships_pair_order_check", sql`${table.userA} < ${table.userB}`),
    check("friendships_requested_by_check", sql`${table.requestedBy} in (${table.userA}, ${table.userB})`)
  ]
);

export const friendEvents = pgTable(
  "friend_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: friendEventTypeEnum("type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index("friend_events_actor_created_index").on(table.actorId, table.createdAt),
    index("friend_events_target_created_index").on(table.targetId, table.createdAt),
    check("friend_events_not_self_check", sql`${table.actorId} <> ${table.targetId}`)
  ]
);

export const blocks = pgTable(
  "blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("blocks_pair_unique").on(table.blockerId, table.blockedId),
    index("blocks_blocked_id_index").on(table.blockedId),
    check("blocks_not_self_check", sql`${table.blockerId} <> ${table.blockedId}`)
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refreshHash: varchar("refresh_hash", { length: 64 }).notNull(),
    familyId: uuid("family_id").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true })
  },
  (table) => [
    uniqueIndex("sessions_refresh_hash_unique").on(table.refreshHash),
    index("sessions_user_id_index").on(table.userId),
    index("sessions_family_id_index").on(table.familyId)
  ]
);

export const presence = pgTable("presence", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow()
});

export const spaces = pgTable(
  "spaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 48 }).notNull(),
    description: varchar("description", { length: 500 }),
    iconKey: text("icon_key"),
    bannerKey: text("banner_key"),
    isPublic: boolean("is_public").notNull().default(false),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviteCode: varchar("invite_code", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [uniqueIndex("spaces_invite_code_unique").on(table.inviteCode), index("spaces_owner_id_index").on(table.ownerId)]
);

export const spaceMembers = pgTable(
  "space_members",
  {
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: spaceRoleEnum("role").notNull().default("member"),
    roleId: uuid("role_id"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [primaryKey({ columns: [table.spaceId, table.userId] }), index("space_members_user_id_index").on(table.userId)]
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: conversationKindEnum("kind").notNull(),
    spaceId: uuid("space_id").references(() => spaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 48 }),
    topic: varchar("topic", { length: 160 }),
    dmKey: varchar("dm_key", { length: 80 }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("conversations_dm_key_unique").on(table.dmKey),
    index("conversations_space_id_index").on(table.spaceId)
  ]
);

export const conversationMembers = pgTable(
  "conversation_members",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index("conversation_members_user_id_index").on(table.userId)
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("text"),
    body: varchar("body", { length: 4000 }).notNull(),
    audioKey: text("audio_key"),
    mediaKey: text("media_key"),
    audioDurationMs: integer("audio_duration_ms"),
    audioWaveform: jsonb("audio_waveform").$type<number[]>(),
    replyToMessageId: uuid("reply_to_message_id"),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    editedHistory: jsonb("edited_history").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true })
  },
  (table) => [
    index("messages_conversation_created_index").on(table.conversationId, table.createdAt),
    index("messages_author_id_index").on(table.authorId),
    check("messages_kind_check", sql`${table.kind} in ('text', 'voice', 'image', 'video')`)
  ]
);

export const messageReactions = pgTable(
  "message_reactions",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.userId, table.emoji] }),
    index("message_reactions_message_id_index").on(table.messageId)
  ]
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
    index("push_subscriptions_user_id_index").on(table.userId)
  ]
);

export const spaceRoles = pgTable(
  "space_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 32 }).notNull(),
    color: varchar("color", { length: 16 }),
    position: integer("position").notNull().default(0),
    permissions: text("permissions").notNull().default("0"),
    isEveryone: boolean("is_everyone").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("space_roles_space_id_index").on(table.spaceId)]
);

export const spaceInvites = pgTable(
  "space_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [uniqueIndex("space_invites_code_unique").on(table.code), index("space_invites_space_id_index").on(table.spaceId)]
);

export const channelOverrides = pgTable(
  "channel_overrides",
  {
    channelId: uuid("channel_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    roleId: uuid("role_id").references(() => spaceRoles.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    allow: text("allow").notNull().default("0"),
    deny: text("deny").notNull().default("0")
  },
  (table) => [primaryKey({ columns: [table.channelId, table.roleId, table.userId] })]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type PrivacySettingsRow = typeof privacySettings.$inferSelect;
export type Friendship = typeof friendships.$inferSelect;
export type FriendEvent = typeof friendEvents.$inferSelect;
export type Block = typeof blocks.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type PresenceRow = typeof presence.$inferSelect;
export type Space = typeof spaces.$inferSelect;
export type SpaceMember = typeof spaceMembers.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type ConversationMember = typeof conversationMembers.$inferSelect;
export type Message = typeof messages.$inferSelect;
