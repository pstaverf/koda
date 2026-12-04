import { CHAT_TYPING_THROTTLE_SECONDS } from "@koda/shared/constants";
import { wsChatTypingPayloadSchema } from "@koda/shared/ws";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { conversationMembers, users } from "../db/schema.js";
import { presentListUser } from "../friends/service.js";
import { redis } from "../redis/client.js";
import { publishToUser, type WsClient } from "./hub.js";

const readRecipients = async (userId: string, conversationId: string): Promise<string[] | null> => {
  const members = await db
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  if (!members.some((member) => member.userId === userId)) {
    return null;
  }
  return members.map((member) => member.userId).filter((memberId) => memberId !== userId);
};

const typingKey = (conversationId: string, userId: string): string => `typing:${conversationId}:${userId}`;

export const handleChatTyping = async (client: WsClient, payload: unknown): Promise<boolean> => {
  const parsed = wsChatTypingPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const conversationId = parsed.data.conversationId;
  const recipients = await readRecipients(client.userId, conversationId);
  if (recipients === null || recipients.length === 0) {
    return true;
  }
  const allowed = await redis.set(typingKey(conversationId, client.userId), "1", "EX", CHAT_TYPING_THROTTLE_SECONDS, "NX");
  if (allowed === null) {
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
  const user = await presentListUser(author);
  for (const recipientId of recipients) {
    publishToUser(recipientId, { type: "chat:typing", payload: { conversationId, user } });
  }
  return true;
};
