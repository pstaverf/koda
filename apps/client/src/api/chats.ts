import type {
  ChatChannel,
  ChatConversation,
  ChatMessage,
  ChatMessageHistory,
  ChatMessagesPage,
  ChatSearchHit,
  ChatSearchResult,
  ChatsOverview,
  ChatSpace,
  NewsChannel,
  NewsSubscribeResult,
  SpaceInviteView,
  SpaceMemberView
} from "@koda/shared/chats";
import { http } from "./http.js";

export const fetchChats = (): Promise<ChatsOverview> => http.get<ChatsOverview>("/chats");

export const fetchNewsChannel = (): Promise<NewsChannel | null> =>
  http.get<NewsChannel | null>("/chats/news");

export const subscribeNewsChannel = (): Promise<NewsSubscribeResult> =>
  http.post<NewsSubscribeResult>("/chats/news/subscribe");

export const createSpace = (name: string): Promise<ChatSpace> => http.post<ChatSpace>("/chats/spaces", { name });

export const createChannel = (spaceId: string, name: string, kind: "text" | "voice" = "text"): Promise<ChatChannel> =>
  http.post<ChatChannel>(`/chats/spaces/${encodeURIComponent(spaceId)}/channels`, { name, kind });

export const joinSpace = (inviteCode: string): Promise<null> =>
  http.post<null>("/chats/spaces/join", { inviteCode });

export const fetchSpaceMembers = (spaceId: string): Promise<SpaceMemberView[]> =>
  http.get<SpaceMemberView[]>(`/chats/spaces/${encodeURIComponent(spaceId)}/members`);

export const setSpaceMemberRole = (spaceId: string, userId: string, role: "admin" | "member"): Promise<null> =>
  http.post<null>(`/chats/spaces/${encodeURIComponent(spaceId)}/members/role`, { userId, role });

export const kickSpaceMember = (spaceId: string, userId: string): Promise<null> =>
  http.post<null>(`/chats/spaces/${encodeURIComponent(spaceId)}/members/kick`, { userId });

export const transferSpaceOwnership = (spaceId: string, newOwnerId: string): Promise<null> =>
  http.post<null>(`/chats/spaces/${encodeURIComponent(spaceId)}/transfer`, { newOwnerId });

export const deleteSpace = (spaceId: string): Promise<null> =>
  http.delete<null>(`/chats/spaces/${encodeURIComponent(spaceId)}`);

export const fetchSpaceInvites = (spaceId: string): Promise<SpaceInviteView[]> =>
  http.get<SpaceInviteView[]>(`/chats/spaces/${encodeURIComponent(spaceId)}/invites`);

export const createSpaceInvite = (
  spaceId: string,
  payload: { maxUses?: number | null; expiresAt?: string | null }
): Promise<{ code: string }> =>
  http.post<{ code: string }>(`/chats/spaces/${encodeURIComponent(spaceId)}/invites`, payload);

export const revokeSpaceInvite = (spaceId: string, code: string): Promise<null> =>
  http.delete<null>(`/chats/spaces/${encodeURIComponent(spaceId)}/invites/${encodeURIComponent(code)}`);

export const openDm = (publicId: string): Promise<ChatConversation> =>
  http.post<ChatConversation>("/chats/dms", { publicId });

export const fetchMessages = (conversationId: string): Promise<ChatMessagesPage> =>
  http.get<ChatMessagesPage>(`/chats/conversations/${encodeURIComponent(conversationId)}/messages`);

export const sendMessage = (
  conversationId: string,
  payload: {
    body?: string;
    audioKey?: string;
    audioDurationMs?: number;
    audioWaveform?: number[];
    replyToMessageId?: string;
    mediaKey?: string;
    mediaKind?: "image" | "video";
    stickerId?: string;
  }
): Promise<ChatMessage> =>
  http.post<ChatMessage>(`/chats/conversations/${encodeURIComponent(conversationId)}/messages`, payload);

export const editMessage = (conversationId: string, messageId: string, body: string): Promise<ChatMessage> =>
  http.patch<ChatMessage>(
    `/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { body }
  );

export const fetchMessageHistory = (conversationId: string, messageId: string): Promise<ChatMessageHistory> =>
  http.get<ChatMessageHistory>(
    `/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/history`
  );

export const markRead = (conversationId: string): Promise<null> =>
  http.post<null>(`/chats/conversations/${encodeURIComponent(conversationId)}/read`);

export const fetchPinnedMessages = (conversationId: string): Promise<ChatMessage[]> =>
  http.get<ChatMessage[]>(`/chats/conversations/${encodeURIComponent(conversationId)}/pinned`);

export const pinMessage = (conversationId: string, messageId: string, pinned: boolean): Promise<null> =>
  http.post<null>(`/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/pin`, { pinned });

export const toggleReaction = (conversationId: string, messageId: string, emoji: string): Promise<{ added: boolean }> =>
  http.post<{ added: boolean }>(
    `/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { emoji }
  );

export const searchChats = async (query: string): Promise<ChatSearchHit[]> => {
  const result = await http.get<ChatSearchResult>(`/chats/search?q=${encodeURIComponent(query)}`);
  return result.hits;
};
