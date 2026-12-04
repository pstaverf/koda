import { z } from "zod";
import { chatMessageSchema } from "./chats.js";
import { isValidTimeZone, WS_SUBSCRIBE_MAX_USERS } from "./constants.js";
import { presenceStatusSchema, publicUserSchema } from "./profile.js";

export const wsClientMessageTypes = ["auth", "presence:subscribe", "chat:typing", "call:signal"] as const;

export const wsServerEventTypes = [
  "auth:ok",
  "presence:update",
  "friends:request_received",
  "friends:request_cancelled",
  "friends:accepted",
  "friends:removed",
  "chat:message",
  "chat:typing",
  "chats:updated",
  "chat:reaction",
  "call:signal"
] as const;

export const wsEnvelopeSchema = z.object({
  type: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  id: z.string().min(1).optional()
});

export const wsAuthPayloadSchema = z.object({
  accessToken: z.string().min(1),
  timezone: z.string().min(1).max(64).refine(isValidTimeZone, { error: "VALIDATION_FAILED" })
});
export type WsAuthPayload = z.infer<typeof wsAuthPayloadSchema>;

export const wsPresenceSubscribePayloadSchema = z.object({
  userIds: z.array(z.uuid()).max(WS_SUBSCRIBE_MAX_USERS)
});
export type WsPresenceSubscribePayload = z.infer<typeof wsPresenceSubscribePayloadSchema>;

export const wsAuthOkPayloadSchema = z.object({
  userId: z.uuid()
});
export type WsAuthOkPayload = z.infer<typeof wsAuthOkPayloadSchema>;

export const wsPresenceUpdatePayloadSchema = z.object({
  userId: z.uuid(),
  status: presenceStatusSchema,
  lastSeenText: z.string().optional()
});
export type WsPresenceUpdatePayload = z.infer<typeof wsPresenceUpdatePayloadSchema>;

export const wsFriendEventPayloadSchema = z.object({
  user: publicUserSchema
});
export type WsFriendEventPayload = z.infer<typeof wsFriendEventPayloadSchema>;

export const wsChatTypingPayloadSchema = z.object({
  conversationId: z.uuid()
});
export type WsChatTypingPayload = z.infer<typeof wsChatTypingPayloadSchema>;

export const wsTypingUpdatePayloadSchema = z.object({
  conversationId: z.uuid(),
  user: publicUserSchema
});
export type WsTypingUpdatePayload = z.infer<typeof wsTypingUpdatePayloadSchema>;

export const wsChatMessagePayloadSchema = z.object({
  message: chatMessageSchema
});
export type WsChatMessagePayload = z.infer<typeof wsChatMessagePayloadSchema>;

export const wsChatsUpdatedPayloadSchema = z.object({
  spaceId: z.uuid().optional()
});
export type WsChatsUpdatedPayload = z.infer<typeof wsChatsUpdatedPayloadSchema>;

export const wsChatReactionPayloadSchema = z.object({
  conversationId: z.uuid(),
  messageId: z.uuid(),
  emoji: z.string().min(1),
  userId: z.uuid(),
  added: z.boolean()
});
export type WsChatReactionPayload = z.infer<typeof wsChatReactionPayloadSchema>;

export const wsCallSignalKindSchema = z.enum(["voice", "video"]);
export type WsCallSignalKind = z.infer<typeof wsCallSignalKindSchema>;

export const wsCallSignalPayloadSchema = z.object({
  callId: z.uuid(),
  conversationId: z.uuid(),
  toUserId: z.uuid(),
  fromUserId: z.uuid().optional(),
  kind: wsCallSignalKindSchema,
  caller: publicUserSchema.optional(),
  signal: z.discriminatedUnion("type", [
    z.object({ type: z.literal("offer"), sdp: z.string().min(1) }),
    z.object({ type: z.literal("answer"), sdp: z.string().min(1) }),
    z.object({ type: z.literal("ice"), candidate: z.unknown() }),
    z.object({ type: z.literal("reject") }),
    z.object({ type: z.literal("busy") }),
    z.object({ type: z.literal("end") })
  ])
});
export type WsCallSignalPayload = z.infer<typeof wsCallSignalPayloadSchema>;

export type WsEnvelope<TType extends string, TPayload> = {
  type: TType;
  payload: TPayload;
  id?: string;
};

export type WsClientMessage =
  | WsEnvelope<"auth", WsAuthPayload>
  | WsEnvelope<"presence:subscribe", WsPresenceSubscribePayload>
  | WsEnvelope<"chat:typing", WsChatTypingPayload>
  | WsEnvelope<"call:signal", WsCallSignalPayload>;

export type WsServerEvent =
  | WsEnvelope<"auth:ok", WsAuthOkPayload>
  | WsEnvelope<"presence:update", WsPresenceUpdatePayload>
  | WsEnvelope<"friends:request_received", WsFriendEventPayload>
  | WsEnvelope<"friends:request_cancelled", WsFriendEventPayload>
  | WsEnvelope<"friends:accepted", WsFriendEventPayload>
  | WsEnvelope<"friends:removed", WsFriendEventPayload>
  | WsEnvelope<"chat:message", WsChatMessagePayload>
  | WsEnvelope<"chat:typing", WsTypingUpdatePayload>
  | WsEnvelope<"chats:updated", WsChatsUpdatedPayload>
  | WsEnvelope<"chat:reaction", WsChatReactionPayload>
  | WsEnvelope<"call:signal", WsCallSignalPayload>;
