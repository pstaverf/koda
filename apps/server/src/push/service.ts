import type { ChatMessage } from "@koda/shared/chats";
import type { PushConfig, PushSubscriptionInput } from "@koda/shared/push";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { pushSubscriptions } from "../db/schema.js";
import { env } from "../env.js";
import { presenceKey } from "../profile/service.js";
import { redis } from "../redis/client.js";
import { pushEnabled, pushPublicKey, sendPush, type PushPayload } from "./webpush.js";

const previewText = (message: ChatMessage): string => {
  if (message.kind === "voice") {
    return "Голосовое сообщение";
  }
  if (message.kind === "image") {
    return "Фото";
  }
  if (message.kind === "video") {
    return "Видео";
  }
  if (message.kind === "sticker") {
    return "Стикер";
  }
  return message.body.slice(0, 140);
};

export const pushConfig = (): PushConfig => ({
  enabled: pushEnabled(),
  publicKey: pushPublicKey()
});

export const savePushSubscription = async (userId: string, input: PushSubscriptionInput): Promise<void> => {
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: input.p256dh, auth: input.auth, lastUsedAt: new Date() }
    });
};

export const removePushSubscription = async (userId: string, endpoint: string): Promise<void> => {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)));
};

export const notifyNewMessage = async (
  message: ChatMessage,
  authorId: string,
  recipientIds: readonly string[]
): Promise<void> => {
  if (!pushEnabled()) {
    return;
  }
  const payload: PushPayload = {
    title: message.author.displayName ?? message.author.publicId,
    body: previewText(message),
    url: `${env.appUrl}/chats?c=${message.conversationId}`,
    tag: `conv-${message.conversationId}`
  };
  for (const userId of recipientIds) {
    if (userId === authorId) {
      continue;
    }
    if ((await redis.exists(presenceKey(userId))) === 1) {
      continue;
    }
    const rows = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    for (const row of rows) {
      const result = await sendPush(row, payload);
      if (result === "gone") {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.id));
      } else if (result === "ok") {
        await db.update(pushSubscriptions).set({ lastUsedAt: new Date() }).where(eq(pushSubscriptions.id, row.id));
      }
    }
  }
};
