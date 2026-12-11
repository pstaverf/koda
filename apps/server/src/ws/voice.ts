import {
  wsVoiceRoomPayloadSchema,
  wsVoiceSignalPayloadSchema,
  type WsVoiceParticipantPayload,
  type WsVoicePeersPayload,
  type WsVoiceSignalPayload
} from "@koda/shared/ws";
import type { PublicUser } from "@koda/shared/profile";
import { eq } from "drizzle-orm";
import { findConversationForMember } from "../chats/service.js";
import { db } from "../db/client.js";
import { users } from "../db/schema.js";
import { presentListUser } from "../friends/service.js";
import { publishToUser } from "./hub.js";
import type { WsClient } from "./hub.js";

type VoiceRoom = Map<string, PublicUser>;

const rooms = new Map<string, VoiceRoom>();

const isVoiceMember = async (userId: string, conversationId: string): Promise<boolean> => {
  try {
    const conversation = await findConversationForMember(userId, conversationId);
    return conversation.kind === "voice";
  } catch {
    return false;
  }
};

export const handleVoiceJoin = async (client: WsClient, payload: unknown): Promise<boolean> => {
  const parsed = wsVoiceRoomPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const { conversationId } = parsed.data;
  if (!(await isVoiceMember(client.userId, conversationId))) {
    return false;
  }
  const rows = await db.select().from(users).where(eq(users.id, client.userId)).limit(1);
  const row = rows[0];
  if (row === undefined) {
    return false;
  }
  const self = await presentListUser(row);
  const room = rooms.get(conversationId) ?? new Map<string, PublicUser>();
  rooms.set(conversationId, room);
  const peers = [...room.values()].filter((user) => user.id !== client.userId);
  room.set(client.userId, self);
  const peersPayload: WsVoicePeersPayload = { conversationId, peers };
  publishToUser(client.userId, { type: "voice:peers", payload: peersPayload });
  const joined: WsVoiceParticipantPayload = { conversationId, user: self };
  for (const userId of room.keys()) {
    if (userId !== client.userId) {
      publishToUser(userId, { type: "voice:joined", payload: joined });
    }
  }
  return true;
};

export const handleVoiceLeave = async (client: WsClient, payload: unknown): Promise<boolean> => {
  const parsed = wsVoiceRoomPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const { conversationId } = parsed.data;
  leaveRoom(client.userId, conversationId);
  return true;
};

export const handleVoiceSignal = async (client: WsClient, payload: unknown): Promise<boolean> => {
  const parsed = wsVoiceSignalPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return false;
  }
  const signal = parsed.data;
  if (signal.toUserId === client.userId) {
    return false;
  }
  const room = rooms.get(signal.conversationId);
  if (room === undefined || !room.has(client.userId) || !room.has(signal.toUserId)) {
    return false;
  }
  const outgoing: WsVoiceSignalPayload = { ...signal, fromUserId: client.userId };
  publishToUser(signal.toUserId, { type: "voice:signal", payload: outgoing });
  return true;
};

export const leaveRoom = (userId: string, conversationId: string): void => {
  const room = rooms.get(conversationId);
  if (room === undefined) {
    return;
  }
  const user = room.get(userId);
  if (user === undefined) {
    return;
  }
  room.delete(userId);
  const left: WsVoiceParticipantPayload = { conversationId, user };
  for (const otherId of room.keys()) {
    publishToUser(otherId, { type: "voice:left", payload: left });
  }
  if (room.size === 0) {
    rooms.delete(conversationId);
  }
};

export const leaveAllVoiceRooms = (userId: string): void => {
  for (const conversationId of [...rooms.keys()]) {
    leaveRoom(userId, conversationId);
  }
};