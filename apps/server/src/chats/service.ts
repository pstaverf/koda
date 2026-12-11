import type {
  ChatChannel,
  ChatConversation,
  ChatDm,
  ChatMessage,
  ChatsOverview,
  ChatSearchHit,
  ChatSpace,
  SpaceInviteView,
  SpaceMemberView
} from "@koda/shared/chats";
import { CHAT_MESSAGES_PAGE_SIZE, NEWS_CHANNEL_NAME } from "@koda/shared/chats";
import type { NewsChannel, NewsSubscribeResult, SendMessageInput } from "@koda/shared/chats";
import type { PublicUser } from "@koda/shared/profile";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db } from "../db/client.js";
import {
  blocks,
  conversationMembers,
  conversations,
  messages,
  messageReactions,
  spaceMembers,
  spaces,
  users,
  type Conversation
} from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { presentListUser } from "../friends/service.js";
import { mediaUrl } from "../media/urls.js";
import { consumeLimit } from "../lib/rateLimit.js";
import { notifyNewMessage } from "../push/service.js";
import { publishToUser } from "../ws/hub.js";
import { Permission } from "@koda/shared/permissions";
import { stickerIdSchema } from "@koda/shared/chats";
import { spaceInvites } from "../db/schema.js";

const inviteCodeBytes = 6;
const messageRateLimit = 120;
const messageRateWindowSeconds = 60;

const normalizeChannelName = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]/g, "")
    .slice(0, 32);

const createInviteCode = (): string => randomBytes(inviteCodeBytes).toString("hex");

const dmKeyFor = (left: string, right: string): string => (left < right ? `${left}:${right}` : `${right}:${left}`);

const likePattern = (value: string): string => `%${value.replace(/[!%_]/g, (char) => `!${char}`)}%`;

type AuthorMap = Map<string, PublicUser>;

const loadAuthors = async (authorIds: readonly string[]): Promise<AuthorMap> => {
  const unique = [...new Set(authorIds)];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await db.select().from(users).where(inArray(users.id, unique));
  const authors: AuthorMap = new Map();
  for (const row of rows) {
    authors.set(row.id, await presentListUser(row));
  }
  return authors;
};

const loadReactions = async (messageIds: readonly string[], viewerId: string): Promise<ReactionMap> => {
  const result: ReactionMap = new Map();
  if (messageIds.length === 0) {
    return result;
  }
  const rows = await db
    .select()
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, [...messageIds]));
  const grouped = new Map<string, Map<string, { count: number; mine: boolean }>>();
  for (const row of rows) {
    if (!grouped.has(row.messageId)) {
      grouped.set(row.messageId, new Map());
    }
    const emojiMap = grouped.get(row.messageId)!;
    const current = emojiMap.get(row.emoji) ?? { count: 0, mine: false };
    current.count += 1;
    if (row.userId === viewerId) {
      current.mine = true;
    }
    emojiMap.set(row.emoji, current);
  }
  for (const [messageId, emojiMap] of grouped) {
    result.set(
      messageId,
      [...emojiMap.entries()].map(([emoji, value]) => ({ emoji, count: value.count, mine: value.mine }))
    );
  }
  for (const messageId of messageIds) {
    if (!result.has(messageId)) {
      result.set(messageId, []);
    }
  }
  return result;
};

type ReactionMap = Map<string, ChatMessage["reactions"]>;

const toMessage = (row: typeof messages.$inferSelect, authors: AuthorMap, reactions: ReactionMap = new Map()): ChatMessage => {
  const author = authors.get(row.authorId);
  if (author === undefined) {
    throw new AppError("NOT_FOUND");
  }
  const sticker = row.kind === "sticker" ? stickerIdSchema.safeParse(row.body) : null;
  const kind =
    sticker !== null && sticker.success
      ? "sticker"
      : row.kind === "voice" || row.kind === "image" || row.kind === "video"
        ? row.kind
        : "text";
  return {
    id: row.id,
    conversationId: row.conversationId,
    author,
    kind,
    body: kind === "sticker" ? "" : row.body,
    audioUrl: mediaUrl(row.audioKey),
    audioDurationMs: row.audioDurationMs,
    audioWaveform: row.audioWaveform ?? null,
    replyToMessageId: row.replyToMessageId ?? null,
    pinnedAt: row.pinnedAt === null ? null : row.pinnedAt.toISOString(),
    mediaUrl: mediaUrl(row.mediaKey),
    mediaKind: kind === "image" || kind === "video" ? kind : null,
    stickerId: sticker !== null && sticker.success ? sticker.data : null,
    reactions: reactions.get(row.id) ?? [],
    editedAt: row.editedAt === null ? null : row.editedAt.toISOString(),
    createdAt: row.createdAt.toISOString()
  };
};

const assertChatUser = async (userId: string): Promise<void> => {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  if (rows.length === 0) {
    throw new AppError("UNAUTHORIZED");
  }
};

const assertNotBlockedPair = async (viewerId: string, targetId: string): Promise<void> => {
  const rows = await db
    .select({ blockerId: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, targetId)),
        and(eq(blocks.blockerId, targetId), eq(blocks.blockedId, viewerId))
      )
    );
  if (rows.some((row) => row.blockerId === targetId)) {
    throw new AppError("NOT_FOUND");
  }
  if (rows.length > 0) {
    throw new AppError("BLOCKED");
  }
};

export const findConversationForMember = async (userId: string, conversationId: string): Promise<Conversation> => {
  const rows = await db
    .select({ conversation: conversations })
    .from(conversations)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, conversations.id),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(eq(conversations.id, conversationId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  return row.conversation;
};

export const conversationView = async (conversation: Conversation, viewerId: string): Promise<ChatConversation> => {
  if (conversation.kind === "channel" || conversation.kind === "voice") {
    const spaceRows =
      conversation.spaceId === null
        ? []
        : await db.select({ name: spaces.name }).from(spaces).where(eq(spaces.id, conversation.spaceId)).limit(1);
    return {
      id: conversation.id,
      kind: conversation.kind === "voice" ? "voice" : "channel",
      name: conversation.name ?? "general",
      topic: conversation.topic,
      spaceId: conversation.spaceId,
      spaceName: spaceRows[0]?.name ?? null,
      peer: null
    };
  }
  const peerRows = await db
    .select({ user: users })
    .from(conversationMembers)
    .innerJoin(users, eq(users.id, conversationMembers.userId))
    .where(
      and(eq(conversationMembers.conversationId, conversation.id), ne(conversationMembers.userId, viewerId))
    )
    .limit(1);
  const peer = peerRows[0]?.user;
  const peerView = peer === undefined ? null : await presentListUser(peer);
  return {
    id: conversation.id,
    kind: "dm",
    name: conversation.name ?? peerView?.displayName ?? "Личный чат",
    topic: null,
    spaceId: null,
    spaceName: null,
    peer: peerView
  };
};

const unreadByConversation = async (userId: string): Promise<Map<string, number>> => {
  const rows = await db
    .select({ conversationId: messages.conversationId, count: sql<number>`count(*)` })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(
      and(
        ne(messages.authorId, userId),
        isNull(messages.deletedAt),
        sql`${messages.createdAt} > ${conversationMembers.lastReadAt}`
      )
    )
    .groupBy(messages.conversationId);
  return new Map(rows.map((row) => [row.conversationId, Number(row.count)]));
};

const latestMessageByConversation = async (conversationIds: readonly string[]): Promise<Map<string, string>> => {
  if (conversationIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ conversationId: messages.conversationId, latest: sql<Date>`max(${messages.createdAt})` })
    .from(messages)
    .where(and(inArray(messages.conversationId, [...conversationIds]), isNull(messages.deletedAt)))
    .groupBy(messages.conversationId);
  return new Map(rows.map((row) => [row.conversationId, row.latest.toISOString()]));
};

const findNewsChannel = async (): Promise<Conversation | null> => {
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(eq(conversations.kind, "channel"), eq(conversations.name, NEWS_CHANNEL_NAME), isNull(conversations.spaceId))
    )
    .limit(1);
  return rows[0] ?? null;
};

export const newsChannelView = async (userId: string): Promise<NewsChannel | null> => {
  const conversation = await findNewsChannel();
  if (conversation === null) {
    return null;
  }
  const memberRows = await db
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversation.id), eq(conversationMembers.userId, userId)))
    .limit(1);
  const unread = await unreadByConversation(userId);
  return {
    id: conversation.id,
    name: conversation.name ?? NEWS_CHANNEL_NAME,
    topic: conversation.topic,
    kind: "text",
    unreadCount: unread.get(conversation.id) ?? 0,
    subscribed: memberRows.length > 0
  };
};

export const subscribeNewsChannel = async (userId: string): Promise<NewsSubscribeResult> => {
  const conversation = await findNewsChannel();
  if (conversation === null) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  await db
    .insert(conversationMembers)
    .values({ conversationId: conversation.id, userId })
    .onConflictDoNothing();
  return { conversationId: conversation.id, subscribed: true };
};

export const listChats = async (userId: string): Promise<ChatsOverview> => {
  await assertChatUser(userId);
  const memberRows = await db
    .select({ space: spaces, role: spaceMembers.role })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(eq(spaceMembers.userId, userId))
    .orderBy(asc(spaces.createdAt));
  const spaceIds = memberRows.map((row) => row.space.id);
  const channelRows =
    spaceIds.length === 0
      ? []
      : await db
          .select({
            id: conversations.id,
            spaceId: conversations.spaceId,
            name: conversations.name,
            topic: conversations.topic,
            kind: conversations.kind,
            createdAt: conversations.createdAt
          })
          .from(conversations)
          .where(and(inArray(conversations.kind, ["channel", "voice"]), inArray(conversations.spaceId, spaceIds)))
          .orderBy(asc(conversations.createdAt));
  const unread = await unreadByConversation(userId);
  const channelsBySpace = new Map<string, ChatChannel[]>();
  for (const channel of channelRows) {
    if (channel.spaceId === null) {
      continue;
    }
    const list = channelsBySpace.get(channel.spaceId) ?? [];
    list.push({
      id: channel.id,
      name: channel.name ?? "general",
      topic: channel.topic,
      kind: channel.kind === "voice" ? "voice" : "text",
      unreadCount: unread.get(channel.id) ?? 0
    });
    channelsBySpace.set(channel.spaceId, list);
  }
  const spaceList: ChatSpace[] = memberRows.map((row) => ({
    id: row.space.id,
    name: row.space.name,
    inviteCode: row.space.inviteCode,
    role: row.role,
    channels: channelsBySpace.get(row.space.id) ?? []
  }));

  const dmRows = await db
    .select({ conversation: conversations })
    .from(conversations)
    .innerJoin(conversationMembers, eq(conversationMembers.conversationId, conversations.id))
    .where(and(eq(conversations.kind, "dm"), eq(conversationMembers.userId, userId)));
  const latest = await latestMessageByConversation(dmRows.map((row) => row.conversation.id));
  const dms: ChatDm[] = [];
  for (const row of dmRows) {
    const view = await conversationView(row.conversation, userId);
    if (view.peer === null) {
      continue;
    }
    dms.push({
      id: view.id,
      user: view.peer,
      unreadCount: unread.get(view.id) ?? 0,
      lastMessageAt: latest.get(view.id) ?? null
    });
  }
  dms.sort((left, right) => {
    const leftTime = left.lastMessageAt === null ? 0 : Date.parse(left.lastMessageAt);
    const rightTime = right.lastMessageAt === null ? 0 : Date.parse(right.lastMessageAt);
    return rightTime - leftTime;
  });
  return { spaces: spaceList, dms, news: await newsChannelView(userId) };
};

const uniqueInviteCode = async (): Promise<string> => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = createInviteCode();
    const existing = await db.select({ id: spaces.id }).from(spaces).where(eq(spaces.inviteCode, code)).limit(1);
    if (existing.length === 0) {
      return code;
    }
  }
  throw new AppError("INTERNAL_ERROR");
};

export const createSpace = async (userId: string, name: string): Promise<ChatSpace> => {
  await assertChatUser(userId);
  const inviteCode = await uniqueInviteCode();
  const created = await db.transaction(async (tx) => {
    const spaceRows = await tx
      .insert(spaces)
      .values({ name: name.trim(), ownerId: userId, inviteCode })
      .returning();
    const space = spaceRows[0];
    if (space === undefined) {
      throw new AppError("INTERNAL_ERROR");
    }
    await tx.insert(spaceMembers).values({ spaceId: space.id, userId, role: "owner" });
    const channelRows = await tx
      .insert(conversations)
      .values({
        kind: "channel",
        spaceId: space.id,
        name: "general",
        topic: "Общий канал",
        createdBy: userId
      })
      .returning();
    const channel = channelRows[0];
    if (channel === undefined) {
      throw new AppError("INTERNAL_ERROR");
    }
    await tx.insert(conversationMembers).values({ conversationId: channel.id, userId });
    return { space, channel };
  });
  return {
    id: created.space.id,
    name: created.space.name,
    inviteCode: created.space.inviteCode,
    role: "owner",
    channels: [
      { id: created.channel.id, name: created.channel.name ?? "general", topic: created.channel.topic, kind: "text", unreadCount: 0 }
    ]
  };
};

const assertSpaceMember = async (spaceId: string, userId: string): Promise<void> => {
  const rows = await db
    .select({ spaceId: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
    .limit(1);
  if (rows.length === 0) {
    throw new AppError("CHAT_NOT_FOUND");
  }
};

export const createChannel = async (userId: string, spaceId: string, rawName: string, kind: "text" | "voice" = "text"): Promise<ChatChannel> => {
  await assertSpaceMember(spaceId, userId);
  const name = normalizeChannelName(rawName);
  if (name.length === 0) {
    throw new AppError("CHAT_NAME_INVALID");
  }
  const existing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
              and(
        inArray(conversations.kind, ["channel", "voice"]),
        eq(conversations.spaceId, spaceId),
        eq(conversations.name, name)
      )
    )
    .limit(1);
  if (existing.length > 0) {
    throw new AppError("CONFLICT");
  }
  const members = await db
    .select({ userId: spaceMembers.userId })
    .from(spaceMembers)
    .where(eq(spaceMembers.spaceId, spaceId));
  const created = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(conversations)
      .values({         kind: kind === "voice" ? "voice" : "channel",
        spaceId,
        name,
        createdBy: userId })
      .returning();
    const channel = rows[0];
    if (channel === undefined) {
      throw new AppError("INTERNAL_ERROR");
    }
    if (members.length > 0) {
      await tx
        .insert(conversationMembers)
        .values(members.map((member) => ({ conversationId: channel.id, userId: member.userId })))
        .onConflictDoNothing();
    }
    return channel;
  });
  const memberIds = members.map((member) => member.userId);
  for (const memberId of memberIds) {
    publishToUser(memberId, { type: "chats:updated", payload: { spaceId } });
  }
  return { id: created.id, name: created.name ?? name, topic: created.topic, kind: kind === "voice" ? "voice" : "text", unreadCount: 0 };
};

export const joinSpace = async (userId: string, inviteCode: string): Promise<void> => {
  await assertChatUser(userId);
  const spaceRows = await db
    .select()
    .from(spaces)
    .where(eq(spaces.inviteCode, inviteCode.trim().toLowerCase()))
    .limit(1);
  const space = spaceRows[0];
  if (space === undefined) {
    throw new AppError("CHAT_INVITE_INVALID");
  }
  const channels = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.kind, "channel"), eq(conversations.spaceId, space.id)));
  await db.transaction(async (tx) => {
    await tx.insert(spaceMembers).values({ spaceId: space.id, userId }).onConflictDoNothing();
    if (channels.length > 0) {
      await tx
        .insert(conversationMembers)
        .values(channels.map((channel) => ({ conversationId: channel.id, userId })))
        .onConflictDoNothing();
    }
  });
  const memberRows = await db
    .select({ userId: spaceMembers.userId })
    .from(spaceMembers)
    .where(eq(spaceMembers.spaceId, space.id));
  for (const member of memberRows) {
    publishToUser(member.userId, { type: "chats:updated", payload: { spaceId: space.id } });
  }
};

export const openDm = async (userId: string, publicId: string): Promise<ChatConversation> => {
  const targetRows = await db
    .select()
    .from(users)
    .where(and(eq(users.publicId, publicId), isNull(users.deletedAt)))
    .limit(1);
  const target = targetRows[0];
  if (target === undefined || target.displayName === null) {
    throw new AppError("NOT_FOUND");
  }
  if (target.id === userId) {
    throw new AppError("CHAT_DM_SELF");
  }
  await assertNotBlockedPair(userId, target.id);
  const dmKey = dmKeyFor(userId, target.id);
  const existing = await db.select().from(conversations).where(eq(conversations.dmKey, dmKey)).limit(1);
  const conversation =
    existing[0] ??
    (
      await db.transaction(async (tx) => {
        const rows = await tx
          .insert(conversations)
          .values({ kind: "dm", dmKey, createdBy: userId })
          .onConflictDoNothing({ target: conversations.dmKey })
          .returning();
        const created = rows[0];
        if (created === undefined) {
          const found = await tx.select().from(conversations).where(eq(conversations.dmKey, dmKey)).limit(1);
          if (found[0] === undefined) {
            throw new AppError("INTERNAL_ERROR");
          }
          return found[0];
        }
        await tx.insert(conversationMembers).values([
          { conversationId: created.id, userId },
          { conversationId: created.id, userId: target.id }
        ]);
        return created;
      })
    );
  const view = await conversationView(conversation, userId);
  for (const memberId of [userId, target.id]) {
    publishToUser(memberId, { type: "chats:updated", payload: {} });
  }
  return view;
};

export const readMessages = async (
  userId: string,
  conversationId: string,
  limit: number = CHAT_MESSAGES_PAGE_SIZE
): Promise<{ conversation: ChatConversation; messages: ChatMessage[] }> => {
  const conversation = await findConversationForMember(userId, conversationId);
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
  const authors = await loadAuthors(rows.map((row) => row.authorId));
  const reactions = await loadReactions(rows.map((row) => row.id), userId);
  const list = rows.reverse().map((row) => toMessage(row, authors, reactions));
  return { conversation: await conversationView(conversation, userId), messages: list };
};

export const readPinnedMessages = async (userId: string, conversationId: string): Promise<ChatMessage[]> => {
  await findConversationForMember(userId, conversationId);
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        isNull(messages.deletedAt),
        isNotNull(messages.pinnedAt)
      )
    )
    .orderBy(desc(messages.pinnedAt))
    .limit(50);
  const authors = await loadAuthors(rows.map((row) => row.authorId));
  const reactions = await loadReactions(rows.map((row) => row.id), userId);
  return rows.map((row) => toMessage(row, authors, reactions));
};

const conversationMemberIds = async (conversationId: string): Promise<string[]> => {
  const rows = await db
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conversationId));
  return rows.map((row) => row.userId);
};

export const sendMessage = async (
  userId: string,
  conversationId: string,
  input: SendMessageInput
): Promise<ChatMessage> => {
  await findConversationForMember(userId, conversationId);
  if (input.replyToMessageId !== undefined) {
    const replyRows = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.id, input.replyToMessageId),
          eq(messages.conversationId, conversationId),
          isNull(messages.deletedAt)
        )
      )
      .limit(1);
    if (replyRows.length === 0) {
      throw new AppError("CHAT_NOT_FOUND");
    }
  }
  if (!(await consumeLimit(`rl:chat_msg:${userId}`, messageRateLimit, messageRateWindowSeconds))) {
    throw new AppError("RATE_LIMITED");
  }
  if (input.audioKey !== undefined && !input.audioKey.startsWith(`audio/${userId}/`)) {
    throw new AppError("FORBIDDEN");
  }
  if (input.audioWaveform !== undefined && input.audioKey === undefined) {
    throw new AppError("VALIDATION_FAILED");
  }
  if (input.mediaKey !== undefined) {
    if (!input.mediaKey.startsWith(`chat/${userId}/`)) {
      throw new AppError("FORBIDDEN");
    }
    if (input.mediaKind === undefined) {
      throw new AppError("VALIDATION_FAILED");
    }
  }
  const kind =
    input.audioKey !== undefined
      ? "voice"
      : input.mediaKey !== undefined
        ? (input.mediaKind ?? "image")
        : input.stickerId !== undefined
          ? "sticker"
          : "text";
  const rows = await db
    .insert(messages)
    .values({
      conversationId,
      authorId: userId,
      kind,
      body:
        input.audioKey === undefined && input.mediaKey === undefined && input.stickerId === undefined
          ? (input.body ?? "").trim()
          : input.stickerId ?? "",
      audioKey: input.audioKey ?? null,
      mediaKey: input.mediaKey ?? null,
      audioDurationMs: input.audioKey === undefined ? null : (input.audioDurationMs ?? null),
      audioWaveform: input.audioKey === undefined ? null : (input.audioWaveform ?? null),
      replyToMessageId: input.replyToMessageId ?? null
    })
    .returning() as Array<typeof messages.$inferSelect>;
  const created = rows[0];
  if (created === undefined) {
    throw new AppError("INTERNAL_ERROR");
  }
  await db
    .update(conversationMembers)
    .set({ lastReadAt: created.createdAt })
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));
  const reactions = await loadReactions([created.id], userId);
  const message = toMessage(created, await loadAuthors([created.authorId]), reactions);
  const memberIds = await conversationMemberIds(conversationId);
  for (const memberId of memberIds) {
    publishToUser(memberId, { type: "chat:message", payload: { message } });
  }
  void notifyNewMessage(message, userId, memberIds).catch(() => undefined);
  return message;
};

export const editMessage = async (
  userId: string,
  conversationId: string,
  messageId: string,
  body: string
): Promise<ChatMessage> => {
  await findConversationForMember(userId, conversationId);
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
    .limit(1);
  const existing = rows[0];
  if (existing === undefined) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  if (existing.authorId !== userId) {
    throw new AppError("FORBIDDEN");
  }
  if (existing.kind !== "text") {
    throw new AppError("VALIDATION_FAILED");
  }
  const nextBody = body.trim();
  if (nextBody === existing.body) {
    return toMessage(existing, await loadAuthors([existing.authorId]), await loadReactions([existing.id], userId));
  }
  if (!(await consumeLimit(`rl:chat_edit:${userId}`, messageRateLimit, messageRateWindowSeconds))) {
    throw new AppError("RATE_LIMITED");
  }
  const editedHistory = [...(existing.editedHistory ?? []), existing.body].slice(-30);
  const updatedRows = await db
    .update(messages)
    .set({ body: nextBody, editedAt: new Date(), editedHistory })
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)))
    .returning() as Array<typeof messages.$inferSelect>;
  const updated = updatedRows[0];
  if (updated === undefined) {
    throw new AppError("INTERNAL_ERROR");
  }
  const message = toMessage(
    updated,
    await loadAuthors([updated.authorId]),
    await loadReactions([updated.id], userId)
  );
  for (const memberId of await conversationMemberIds(conversationId)) {
    publishToUser(memberId, {
      type: "chat:message:updated",
      payload: { conversationId, messageId }
    });
  }
  return message;
};

export const readMessageHistory = async (
  userId: string,
  conversationId: string,
  messageId: string
): Promise<{ message: ChatMessage; history: string[] }> => {
  await findConversationForMember(userId, conversationId);
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  return {
    message: toMessage(row, await loadAuthors([row.authorId]), await loadReactions([row.id], userId)),
    history: [...(row.editedHistory ?? [])].reverse()
  };
};

export const toggleMessageReaction = async (
  userId: string,
  conversationId: string,
  messageId: string,
  emoji: string
): Promise<{ added: boolean }> => {
  await findConversationForMember(userId, conversationId);
  const messageRows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
    .limit(1);
  if (messageRows.length === 0) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  const existing = await db
    .select({ userId: messageReactions.userId })
    .from(messageReactions)
    .where(
      and(
        eq(messageReactions.messageId, messageId),
        eq(messageReactions.userId, userId),
        eq(messageReactions.emoji, emoji)
      )
    )
    .limit(1);
  let added = false;
  if (existing.length > 0) {
    await db
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.userId, userId),
          eq(messageReactions.emoji, emoji)
        )
      );
  } else {
    await db
      .insert(messageReactions)
      .values({ messageId, userId, emoji })
      .onConflictDoNothing();
    added = true;
  }
  for (const memberId of await conversationMemberIds(conversationId)) {
    publishToUser(memberId, { type: "chat:reaction", payload: { conversationId, messageId, emoji, userId, added } });
  }
  return { added };
};

export const markConversationRead = async (userId: string, conversationId: string): Promise<void> => {
  await findConversationForMember(userId, conversationId);
  await db
    .update(conversationMembers)
    .set({ lastReadAt: new Date() })
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)));
};

const rolePermissions = (role: string): bigint => {
  if (role === "owner") {
    return (1n << 63n) - 1n;
  }
  if (role === "admin") {
    return (
      Permission.VIEW_CHANNEL |
      Permission.SEND_MESSAGES |
      Permission.MANAGE_MESSAGES |
      Permission.ATTACH_FILES |
      Permission.ADD_REACTIONS |
      Permission.CONNECT_VOICE |
      Permission.SPEAK |
      Permission.MUTE_MEMBERS |
      Permission.MOVE_MEMBERS |
      Permission.MANAGE_CHANNELS |
      Permission.KICK_MEMBERS |
      Permission.CREATE_INVITE |
      Permission.MANAGE_NICKNAMES |
      Permission.VIEW_AUDIT_LOG
    );
  }
  return (
    Permission.VIEW_CHANNEL |
    Permission.SEND_MESSAGES |
    Permission.ATTACH_FILES |
    Permission.ADD_REACTIONS |
    Permission.CONNECT_VOICE |
    Permission.SPEAK |
    Permission.CREATE_INVITE |
    Permission.CHANGE_NICKNAME
  );
};

export const spacePermissions = async (userId: string, spaceId: string): Promise<bigint> => {
  const rows = await db
    .select({ role: spaceMembers.role })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return 0n;
  }
  return rolePermissions(row.role);
};

export const transferSpaceOwnership = async (userId: string, spaceId: string, newOwnerId: string): Promise<void> => {
  const perms = await spacePermissions(userId, spaceId);
  if ((perms & (1n << 63n)) !== (1n << 63n)) {
    throw new AppError("FORBIDDEN");
  }
  if (userId === newOwnerId) {
    throw new AppError("VALIDATION_FAILED");
  }
  const memberRows = await db
    .select({ userId: spaceMembers.userId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, newOwnerId)))
    .limit(1);
  if (memberRows.length === 0) {
    throw new AppError("NOT_FOUND");
  }
  await db.transaction(async (tx) => {
    await tx.update(spaces).set({ ownerId: newOwnerId }).where(eq(spaces.id, spaceId));
    await tx.update(spaceMembers).set({ role: "owner" }).where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, newOwnerId)));
    await tx.update(spaceMembers).set({ role: "admin" }).where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)));
  });
};

export const deleteSpace = async (userId: string, spaceId: string): Promise<void> => {
  const spaceRows = await db.select({ ownerId: spaces.ownerId }).from(spaces).where(eq(spaces.id, spaceId)).limit(1);
  const space = spaceRows[0];
  if (space === undefined || space.ownerId !== userId) {
    throw new AppError("FORBIDDEN");
  }
  await db.delete(spaces).where(eq(spaces.id, spaceId));
};

export const createSpaceInvite = async (userId: string, spaceId: string, maxUses: number | null, expiresAt: string | null): Promise<{ code: string }> => {
  const perms = await spacePermissions(userId, spaceId);
  if ((perms & Permission.CREATE_INVITE) !== Permission.CREATE_INVITE && (perms & (1n << 63n)) !== (1n << 63n)) {
    throw new AppError("FORBIDDEN");
  }
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100)) {
    throw new AppError("VALIDATION_FAILED");
  }
  let expiresDate: Date | null = null;
  if (expiresAt !== null) {
    expiresDate = new Date(expiresAt);
    if (Number.isNaN(expiresDate.getTime()) || expiresDate.getTime() <= Date.now()) {
      throw new AppError("VALIDATION_FAILED");
    }
    if (expiresDate.getTime() > Date.now() + 90 * 86400000) {
      throw new AppError("VALIDATION_FAILED");
    }
  }
  let code = "";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = randomBytes(5).toString("hex");
    const existing = await db.select({ id: spaceInvites.id }).from(spaceInvites).where(eq(spaceInvites.code, candidate)).limit(1);
    if (existing.length === 0) {
      code = candidate;
      break;
    }
  }
  if (code.length === 0) {
    throw new AppError("INTERNAL_ERROR");
  }
  await db.insert(spaceInvites).values({
    spaceId,
    code,
    creatorId: userId,
    maxUses: maxUses ?? null,
    expiresAt: expiresDate
  });
  return { code };
};

export const revokeSpaceInvite = async (userId: string, spaceId: string, code: string): Promise<void> => {
  const rows = await db
    .select({ spaceId: spaceInvites.spaceId })
    .from(spaceInvites)
    .where(and(eq(spaceInvites.spaceId, spaceId), eq(spaceInvites.code, code)))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    throw new AppError("NOT_FOUND");
  }
  const perms = await spacePermissions(userId, row.spaceId);
  if ((perms & (1n << 63n)) !== (1n << 63n)) {
    throw new AppError("FORBIDDEN");
  }
  await db.delete(spaceInvites).where(and(eq(spaceInvites.spaceId, spaceId), eq(spaceInvites.code, code)));
};

export const joinBySpaceInvite = async (userId: string, code: string): Promise<{ spaceId: string }> => {
  await assertChatUser(userId);
  const rows = await db.select().from(spaceInvites).where(eq(spaceInvites.code, code)).limit(1);
  const invite = rows[0];
  if (invite === undefined) {
    throw new AppError("CHAT_INVITE_INVALID");
  }
  if (invite.expiresAt !== null && invite.expiresAt.getTime() < Date.now()) {
    throw new AppError("CHAT_INVITE_INVALID");
  }
  if (invite.maxUses !== null && invite.uses >= invite.maxUses) {
    throw new AppError("CHAT_INVITE_INVALID");
  }
  const spaceRows = await db.select().from(spaces).where(eq(spaces.id, invite.spaceId)).limit(1);
  const space = spaceRows[0];
  if (space === undefined) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  const channels = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(inArray(conversations.kind, ["channel", "voice"]), eq(conversations.spaceId, space.id)));
  await db.transaction(async (tx) => {
    await tx.insert(spaceMembers).values({ spaceId: space.id, userId }).onConflictDoNothing();
    if (channels.length > 0) {
      await tx
        .insert(conversationMembers)
        .values(channels.map((channel) => ({ conversationId: channel.id, userId })))
        .onConflictDoNothing();
    }
    await tx.update(spaceInvites).set({ uses: invite.uses + 1 }).where(eq(spaceInvites.id, invite.id));
  });
  const memberRows = await db.select({ userId: spaceMembers.userId }).from(spaceMembers).where(eq(spaceMembers.spaceId, space.id));
  for (const member of memberRows) {
    publishToUser(member.userId, { type: "chats:updated", payload: { spaceId: space.id } });
  }
  return { spaceId: space.id };
};

export const pinMessage = async (userId: string, conversationId: string, messageId: string, pinned: boolean): Promise<void> => {
  const conversation = await findConversationForMember(userId, conversationId);
  if (conversation.kind !== "dm" && conversation.spaceId !== null) {
    const perms = await spacePermissions(userId, conversation.spaceId);
    if ((perms & Permission.MANAGE_MESSAGES) !== Permission.MANAGE_MESSAGES && (perms & (1n << 63n)) !== (1n << 63n)) {
      throw new AppError("FORBIDDEN");
    }
  }
  const messageRows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
    .limit(1);
  if (messageRows.length === 0) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  await db
    .update(messages)
    .set({ pinnedAt: pinned ? new Date() : null })
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)));
  for (const memberId of await conversationMemberIds(conversationId)) {
    publishToUser(memberId, { type: "chats:updated", payload: {} });
  }
};

export const listSpaceMembers = async (userId: string, spaceId: string): Promise<SpaceMemberView[]> => {
  await assertSpaceMember(spaceId, userId);
  const rows = await db
    .select({
      userId: spaceMembers.userId,
      role: spaceMembers.role,
      joinedAt: spaceMembers.joinedAt,
      user: users
    })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.spaceId, spaceId), isNull(users.deletedAt)))
    .orderBy(asc(spaceMembers.joinedAt));
  const members: SpaceMemberView[] = [];
  for (const row of rows) {
    members.push({
      userId: row.userId,
      role: row.role,
      joinedAt: row.joinedAt.toISOString(),
      user: await presentListUser(row.user)
    });
  }
  return members;
};

const notifySpaceMembers = async (spaceId: string): Promise<void> => {
  const rows = await db.select({ userId: spaceMembers.userId }).from(spaceMembers).where(eq(spaceMembers.spaceId, spaceId));
  for (const row of rows) {
    publishToUser(row.userId, { type: "chats:updated", payload: { spaceId } });
  }
};

const spaceOwnerId = async (spaceId: string): Promise<string> => {
  const rows = await db.select({ ownerId: spaces.ownerId }).from(spaces).where(eq(spaces.id, spaceId)).limit(1);
  const owner = rows[0];
  if (owner === undefined) {
    throw new AppError("CHAT_NOT_FOUND");
  }
  return owner.ownerId;
};

export const setSpaceMemberRole = async (
  userId: string,
  spaceId: string,
  targetUserId: string,
  role: "admin" | "member"
): Promise<void> => {
  if ((await spaceOwnerId(spaceId)) !== userId) {
    throw new AppError("FORBIDDEN");
  }
  const targetRows = await db
    .select({ role: spaceMembers.role })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, targetUserId)))
    .limit(1);
  const target = targetRows[0];
  if (target === undefined) {
    throw new AppError("NOT_FOUND");
  }
  if (target.role === "owner") {
    throw new AppError("VALIDATION_FAILED");
  }
  await db
    .update(spaceMembers)
    .set({ role })
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, targetUserId)));
  await notifySpaceMembers(spaceId);
};

export const kickSpaceMember = async (userId: string, spaceId: string, targetUserId: string): Promise<void> => {
  if (userId === targetUserId) {
    throw new AppError("VALIDATION_FAILED");
  }
  const actorRows = await db
    .select({ role: spaceMembers.role })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
    .limit(1);
  const actor = actorRows[0];
  if (actor === undefined || actor.role === "member") {
    throw new AppError("FORBIDDEN");
  }
  const targetRows = await db
    .select({ role: spaceMembers.role })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, targetUserId)))
    .limit(1);
  const target = targetRows[0];
  if (target === undefined) {
    throw new AppError("NOT_FOUND");
  }
  if (target.role === "owner" || (target.role === "admin" && actor.role !== "owner")) {
    throw new AppError("FORBIDDEN");
  }
  const channelRows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.spaceId, spaceId));
  await db.transaction(async (tx) => {
    await tx
      .delete(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, targetUserId)));
    if (channelRows.length > 0) {
      await tx
        .delete(conversationMembers)
        .where(
          and(
            eq(conversationMembers.userId, targetUserId),
            inArray(conversationMembers.conversationId, channelRows.map((row) => row.id))
          )
        );
    }
  });
  publishToUser(targetUserId, { type: "chats:updated", payload: { spaceId } });
  await notifySpaceMembers(spaceId);
};

export const listSpaceInvites = async (userId: string, spaceId: string): Promise<SpaceInviteView[]> => {
  const perms = await spacePermissions(userId, spaceId);
  if ((perms & Permission.CREATE_INVITE) !== Permission.CREATE_INVITE && (perms & (1n << 63n)) !== (1n << 63n)) {
    throw new AppError("FORBIDDEN");
  }
  const rows = await db
    .select()
    .from(spaceInvites)
    .where(eq(spaceInvites.spaceId, spaceId))
    .orderBy(desc(spaceInvites.createdAt));
  return rows.map((row) => ({
    code: row.code,
    uses: row.uses,
    maxUses: row.maxUses,
    expiresAt: row.expiresAt === null ? null : row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString()
  }));
};

export const searchChats = async (userId: string, query: string): Promise<ChatSearchHit[]> => {
  const rows = await db
    .select({ message: messages, conversation: conversations })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, conversations.id),
        eq(conversationMembers.userId, userId)
      )
    )
    .where(and(isNull(messages.deletedAt), sql`${messages.body} ilike ${likePattern(query)} escape '!'`))
    .orderBy(desc(messages.createdAt))
    .limit(30);
  const authors = await loadAuthors(rows.map((row) => row.message.authorId));
  const reactions = await loadReactions(rows.map((row) => row.message.id), userId);
  const hits: ChatSearchHit[] = [];
  for (const row of rows) {
    hits.push({ message: toMessage(row.message, authors, reactions), conversation: await conversationView(row.conversation, userId) });
  }
  return hits;
};
