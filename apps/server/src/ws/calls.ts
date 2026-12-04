import { wsCallSignalPayloadSchema, type WsCallSignalPayload } from "@koda/shared/ws";
import { findConversationForMember } from "../chats/service.js";
import { publishToUser } from "./hub.js";
import type { WsClient } from "./hub.js";

const isDmMember = async (userId: string, conversationId: string): Promise<boolean> => {
  try {
    const conversation = await findConversationForMember(userId, conversationId);
    return conversation.kind === "dm";
  } catch {
    return false;
  }
};

export const handleCallSignal = async (
  client: WsClient,
  payload: unknown
): Promise<boolean> => {
  const parsed = wsCallSignalPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const signal = parsed.data;
  if (signal.toUserId === client.userId) {
    return false;
  }
  const allowed = await Promise.all([
    isDmMember(client.userId, signal.conversationId),
    isDmMember(signal.toUserId, signal.conversationId)
  ]);
  if (!allowed.every(Boolean)) {
    return false;
  }
  const outgoing: WsCallSignalPayload = {
    ...signal,
    fromUserId: client.userId
  };
  publishToUser(signal.toUserId, { type: "call:signal", payload: outgoing });
  return true;
};