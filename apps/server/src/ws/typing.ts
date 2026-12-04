import { CHAT_TYPING_THROTTLE_SECONDS } from "@koda/shared/constants";
import type { PublicUser } from "@koda/shared/profile";
import { wsChatTypingPayloadSchema } from "@koda/shared/ws";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { conversationMembers, conversations, users } from "../db/schema.js";
import { mediaUrl } from "../media/urls.js";
import { redis } from "../redis/client.js";
import { publishToUser, type WsClient } from "./hub.js";

const readRecipients = async (userId: string, conversationId: string): Promise<string[] | null> => {
  const membership = await db
    .select({ conversationId: conversations.id })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  if (membership.length === 0) {
    return null;
  }
  const members = await db
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  return members.map((member) => member.userId).filter((memberId) => memberId !== userId);
};

const typingKey = (conversationId: string, userId: string): string => `typing:${conversationId}:${userId}`;

export const handleChatTyping = async (client: WsClient, payload: unknown): Promise<boolean> => {
  const parsed = wsChatTypingPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const conversationId = parsed.data.conversationId;
  const allowed = await redis.set(typingKey(conversationId, client.userId), "1", "EX", CHAT_TYPING_THROTTLE_SECONDS, "NX");
  if (allowed === null) {
    return true;
  }
  const recipients = await readRecipients(client.userId, conversationId);
  if (recipients === null || recipients.length === 0) {
    return true;
  }
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.id, client.userId), isNull(users.deletedAt)))
    .limit(1);
  const author = rows[0];
  if (author === undefined) {
    return true;
  }
  const user: PublicUser = {
    id: author.id,
    publicId: author.publicId,
    displayName: author.displayName ?? author.publicId,
    avatarUrl: mediaUrl(author.avatarKey),
    bio: null,
    bannerUrl: null,
    bannerStyle: null,
    isAdmin: author.isAdmin
  };
  for (const recipientId of recipients) {
    publishToUser(recipientId, { type: "chat:typing", payload: { conversationId, user } });
  }
  return true;
};
