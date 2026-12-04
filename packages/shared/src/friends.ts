import { z } from "zod";
import { FRIEND_HISTORY_PAGE_SIZE } from "./constants.js";
import { friendStateSchema, publicIdSchema, publicUserSchema } from "./profile.js";

export const targetUserInput = z.object({
  publicId: publicIdSchema
});
export type TargetUserInput = z.infer<typeof targetUserInput>;

export const friendListItemSchema = z.object({
  user: publicUserSchema,
  friendsSince: z.string()
});
export type FriendListItem = z.infer<typeof friendListItemSchema>;

export const friendRequestItemSchema = z.object({
  user: publicUserSchema,
  createdAt: z.string()
});
export type FriendRequestItem = z.infer<typeof friendRequestItemSchema>;

export const friendsOverviewSchema = z.object({
  friends: z.array(friendListItemSchema),
  incoming: z.array(friendRequestItemSchema),
  outgoing: z.array(friendRequestItemSchema),
  incomingCount: z.number().int()
});
export type FriendsOverview = z.infer<typeof friendsOverviewSchema>;

export const friendStateResultSchema = z.object({
  state: friendStateSchema
});
export type FriendStateResult = z.infer<typeof friendStateResultSchema>;

export const friendEventTypeSchema = z.enum(["requested", "accepted", "declined", "cancelled", "removed"]);
export type FriendEventType = z.infer<typeof friendEventTypeSchema>;

export const friendHistoryDirectionSchema = z.enum(["incoming", "outgoing"]);
export type FriendHistoryDirection = z.infer<typeof friendHistoryDirectionSchema>;

export const friendHistoryItemSchema = z.object({
  id: z.uuid(),
  type: friendEventTypeSchema,
  direction: friendHistoryDirectionSchema,
  user: publicUserSchema,
  createdAt: z.string()
});
export type FriendHistoryItem = z.infer<typeof friendHistoryItemSchema>;

const friendHistoryCursorPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[0-9a-fA-F-]{36}$/;

export const friendHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(FRIEND_HISTORY_PAGE_SIZE).optional(),
  before: z.string().max(80).regex(friendHistoryCursorPattern, { error: "VALIDATION_FAILED" }).optional()
});
export type FriendHistoryQuery = z.infer<typeof friendHistoryQuerySchema>;

export const friendHistorySchema = z.object({
  items: z.array(friendHistoryItemSchema),
  nextBefore: z.string().nullable()
});
export type FriendHistory = z.infer<typeof friendHistorySchema>;

export const blockedUserItemSchema = z.object({
  user: publicUserSchema,
  blockedAt: z.string()
});
export type BlockedUserItem = z.infer<typeof blockedUserItemSchema>;

export const blocksOverviewSchema = z.object({
  blocks: z.array(blockedUserItemSchema)
});
export type BlocksOverview = z.infer<typeof blocksOverviewSchema>;
