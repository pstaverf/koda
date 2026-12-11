import { z } from "zod";
import { publicIdSchema, publicUserSchema } from "./profile.js";

export const CHAT_MESSAGE_MAX_LENGTH = 4000;
export const CHAT_SPACE_NAME_MAX_LENGTH = 48;
export const CHAT_CHANNEL_NAME_MAX_LENGTH = 32;
export const CHAT_TOPIC_MAX_LENGTH = 160;
export const CHAT_MESSAGES_PAGE_SIZE = 80;
export const NEWS_CHANNEL_NAME = "Koda News";
export const CHAT_VOICE_MAX_SECONDS = 300;
export const CHAT_VOICE_MAX_BYTES = 8 * 1024 * 1024;

export const spaceNameSchema = z
  .string()
  .trim()
  .min(2, { error: "CHAT_NAME_INVALID" })
  .max(CHAT_SPACE_NAME_MAX_LENGTH, { error: "CHAT_NAME_INVALID" });

export const channelNameSchema = z
  .string()
  .trim()
  .min(1, { error: "CHAT_NAME_INVALID" })
  .max(CHAT_CHANNEL_NAME_MAX_LENGTH, { error: "CHAT_NAME_INVALID" });

export const messageBodySchema = z
  .string()
  .trim()
  .min(1, { error: "CHAT_MESSAGE_EMPTY" })
  .max(CHAT_MESSAGE_MAX_LENGTH, { error: "CHAT_MESSAGE_TOO_LONG" });

export const createSpaceInput = z.object({ name: spaceNameSchema });
export type CreateSpaceInput = z.infer<typeof createSpaceInput>;

export const createChannelInput = z.object({ name: channelNameSchema, kind: z.enum(["text", "voice"]).optional() });
export type CreateChannelInput = z.infer<typeof createChannelInput>;

export const createDmInput = z.object({ publicId: publicIdSchema });
export type CreateDmInput = z.infer<typeof createDmInput>;

export const CHAT_STICKERS = [
  "wave",
  "party",
  "heart",
  "fire",
  "laugh",
  "cool",
  "sleep",
  "rocket",
  "star",
  "coffee",
  "cat",
  "fox"
] as const;
export const stickerIdSchema = z.enum(CHAT_STICKERS);
export type StickerId = z.infer<typeof stickerIdSchema>;

export const sendMessageInput = z
  .object({
    body: messageBodySchema.optional(),
    audioKey: z.string().min(8).max(240).optional(),
    audioDurationMs: z.coerce.number().int().min(200).max(CHAT_VOICE_MAX_SECONDS * 1000).optional(),
    audioWaveform: z.array(z.number()).max(256).optional(),
    replyToMessageId: z.uuid().optional(),
    mediaKey: z.string().min(8).max(240).optional(),
    mediaKind: z.enum(["image", "video"]).optional(),
    stickerId: stickerIdSchema.optional()
  })
  .refine(
    (value) =>
      (value.body !== undefined && value.body.length > 0) ||
      value.audioKey !== undefined ||
      value.mediaKey !== undefined ||
      value.stickerId !== undefined,
    { error: "CHAT_MESSAGE_EMPTY" }
  )
  .refine((value) => value.audioKey === undefined || value.audioDurationMs !== undefined, {
    error: "VALIDATION_FAILED"
  })
  .refine((value) => value.mediaKey === undefined || value.mediaKind !== undefined, {
    error: "VALIDATION_FAILED"
  })
  .refine((value) => value.stickerId === undefined || value.body === undefined, {
    error: "VALIDATION_FAILED"
  })
  .refine(
    (value) =>
      value.stickerId === undefined ||
      (value.audioKey === undefined && value.mediaKey === undefined && value.mediaKind === undefined),
    { error: "VALIDATION_FAILED" }
  );
export type SendMessageInput = z.infer<typeof sendMessageInput>;

export const chatMessageKindSchema = z.enum(["text", "voice", "image", "video", "sticker"]);
export type ChatMessageKind = z.infer<typeof chatMessageKindSchema>;

export const voiceUploadResultSchema = z.object({
  audioKey: z.string(),
  audioUrl: z.string()
});
export type VoiceUploadResult = z.infer<typeof voiceUploadResultSchema>;

export const joinSpaceInput = z.object({
  inviteCode: z.string().trim().min(4, { error: "CHAT_INVITE_INVALID" }).max(24, { error: "CHAT_INVITE_INVALID" })
});
export type JoinSpaceInput = z.infer<typeof joinSpaceInput>;

export const conversationParamsSchema = z.object({
  conversationId: z.uuid()
});
export type ConversationParams = z.infer<typeof conversationParamsSchema>;

export const conversationMessageParamsSchema = z.object({
  conversationId: z.uuid(),
  messageId: z.uuid()
});
export type ConversationMessageParams = z.infer<typeof conversationMessageParamsSchema>;

export const spaceParamsSchema = z.object({
  spaceId: z.uuid()
});
export type SpaceParams = z.infer<typeof spaceParamsSchema>;

export const chatMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(CHAT_MESSAGES_PAGE_SIZE).optional()
});
export type ChatMessagesQuery = z.infer<typeof chatMessagesQuerySchema>;

export const chatSearchQuerySchema = z.object({
  q: z.string().trim().min(2, { error: "CHAT_SEARCH_TOO_SHORT" }).max(80, { error: "VALIDATION_FAILED" })
});
export type ChatSearchQuery = z.infer<typeof chatSearchQuerySchema>;

export const chatReactionSchema = z.object({
  emoji: z.string(),
  count: z.number().int().min(0),
  mine: z.boolean()
});
export type ChatReaction = z.infer<typeof chatReactionSchema>;

export const chatMessageSchema = z.object({
  editedAt: z.string().nullable().default(null),
  id: z.uuid(),
  conversationId: z.uuid(),
  author: publicUserSchema,
  kind: chatMessageKindSchema,
  body: z.string(),
  audioUrl: z.string().nullable(),
  audioDurationMs: z.number().int().nullable(),
  audioWaveform: z.array(z.number()).nullable().default(null),
  replyToMessageId: z.uuid().nullable().default(null),
  pinnedAt: z.string().nullable().default(null),
  mediaUrl: z.string().nullable(),
  mediaKind: z.enum(["image", "video"]).nullable(),
  stickerId: stickerIdSchema.nullable().default(null),
  reactions: z.array(chatReactionSchema).default([]),
  createdAt: z.string()
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatChannelSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  topic: z.string().nullable(),
  kind: z.enum(["text", "voice"]).default("text"),
  unreadCount: z.number().int()
});
export type ChatChannel = z.infer<typeof chatChannelSchema>;

export const chatSpaceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  inviteCode: z.string(),
  role: z.enum(["owner", "member", "admin"]),
  channels: z.array(chatChannelSchema)
});
export type ChatSpace = z.infer<typeof chatSpaceSchema>;

export const spaceMemberRoleSchema = z.enum(["owner", "admin", "member"]);
export type SpaceMemberRole = z.infer<typeof spaceMemberRoleSchema>;

export const spaceMemberSchema = z.object({
  userId: z.uuid(),
  user: publicUserSchema,
  role: spaceMemberRoleSchema,
  joinedAt: z.string()
});
export type SpaceMemberView = z.infer<typeof spaceMemberSchema>;

export const spaceInviteSchema = z.object({
  code: z.string(),
  uses: z.number().int().min(0),
  maxUses: z.number().int().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string()
});
export type SpaceInviteView = z.infer<typeof spaceInviteSchema>;

export const setMemberRoleInput = z.object({
  userId: z.uuid(),
  role: z.enum(["admin", "member"])
});
export type SetMemberRoleInput = z.infer<typeof setMemberRoleInput>;

export const kickMemberInput = z.object({ userId: z.uuid() });
export type KickMemberInput = z.infer<typeof kickMemberInput>;

export const transferOwnershipInput = z.object({ newOwnerId: z.uuid() });
export type TransferOwnershipInput = z.infer<typeof transferOwnershipInput>;

export const createInviteInput = z.object({
  maxUses: z.union([z.coerce.number().int().min(1).max(100), z.null()]).optional(),
  expiresAt: z.union([z.string().datetime(), z.null()]).optional()
});
export type CreateInviteInput = z.infer<typeof createInviteInput>;

export const pinMessageInput = z.object({ pinned: z.boolean() });
export type PinMessageInput = z.infer<typeof pinMessageInput>;

export const editMessageInput = z.object({ body: messageBodySchema });
export type EditMessageInput = z.infer<typeof editMessageInput>;

export const chatMessageHistorySchema = z.object({
  message: chatMessageSchema,
  history: z.array(z.string())
});
export type ChatMessageHistory = z.infer<typeof chatMessageHistorySchema>;

export const chatDmSchema = z.object({
  id: z.uuid(),
  user: publicUserSchema,
  unreadCount: z.number().int(),
  lastMessageAt: z.string().nullable()
});
export type ChatDm = z.infer<typeof chatDmSchema>;

export const newsChannelSchema = chatChannelSchema.extend({
  subscribed: z.boolean()
});
export type NewsChannel = z.infer<typeof newsChannelSchema>;

export const chatsOverviewSchema = z.object({
  spaces: z.array(chatSpaceSchema),
  dms: z.array(chatDmSchema),
  news: newsChannelSchema.nullable()
});
export type ChatsOverview = z.infer<typeof chatsOverviewSchema>;

export const chatConversationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["channel", "dm", "voice"]),
  name: z.string(),
  topic: z.string().nullable(),
  spaceId: z.uuid().nullable(),
  spaceName: z.string().nullable(),
  peer: publicUserSchema.nullable()
});
export type ChatConversation = z.infer<typeof chatConversationSchema>;

export const chatMessagesPageSchema = z.object({
  conversation: chatConversationSchema,
  messages: z.array(chatMessageSchema)
});
export type ChatMessagesPage = z.infer<typeof chatMessagesPageSchema>;

export const chatSearchHitSchema = z.object({
  message: chatMessageSchema,
  conversation: chatConversationSchema
});
export type ChatSearchHit = z.infer<typeof chatSearchHitSchema>;

export const chatMediaUploadResultSchema = z.object({
  mediaKey: z.string(),
  mediaUrl: z.string()
});
export type ChatMediaUploadResult = z.infer<typeof chatMediaUploadResultSchema>;

export const chatReactionInputSchema = z.object({
  emoji: z.string().trim().min(1).max(16)
});
export type ChatReactionInput = z.infer<typeof chatReactionInputSchema>;

export const chatSearchResultSchema = z.object({
  hits: z.array(chatSearchHitSchema)
});
export type ChatSearchResult = z.infer<typeof chatSearchResultSchema>;

export const newsSubscribeResultSchema = z.object({
  conversationId: z.uuid(),
  subscribed: z.boolean()
});
export type NewsSubscribeResult = z.infer<typeof newsSubscribeResultSchema>;
