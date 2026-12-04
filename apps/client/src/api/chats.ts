import type {
  ChatChannel,
  ChatConversation,
  ChatMessage,
  ChatMessagesPage,
  ChatSearchHit,
  ChatSearchResult,
  ChatsOverview,
  ChatSpace,
  NewsChannel,
  NewsSubscribeResult
} from "@koda/shared/chats";
import { http } from "./http.js";

export const fetchChats = (): Promise<ChatsOverview> => http.get<ChatsOverview>("/chats");

export const fetchNewsChannel = (): Promise<NewsChannel | null> =>
  http.get<NewsChannel | null>("/chats/news");

export const subscribeNewsChannel = (): Promise<NewsSubscribeResult> =>
  http.post<NewsSubscribeResult>("/chats/news/subscribe");

export const createSpace = (name: string): Promise<ChatSpace> => http.post<ChatSpace>("/chats/spaces", { name });

export const createChannel = (spaceId: string, name: string): Promise<ChatChannel> =>
  http.post<ChatChannel>(`/chats/spaces/${encodeURIComponent(spaceId)}/channels`, { name });

export const joinSpace = (inviteCode: string): Promise<null> =>
  http.post<null>("/chats/spaces/join", { inviteCode });

export const openDm = (publicId: string): Promise<ChatConversation> =>
  http.post<ChatConversation>("/chats/dms", { publicId });

export const fetchMessages = (conversationId: string): Promise<ChatMessagesPage> =>
  http.get<ChatMessagesPage>(`/chats/conversations/${encodeURIComponent(conversationId)}/messages`);

export const sendMessage = (
  conversationId: string,
  payload: { body?: string; audioKey?: string; audioDurationMs?: number }
): Promise<ChatMessage> =>
  http.post<ChatMessage>(`/chats/conversations/${encodeURIComponent(conversationId)}/messages`, payload);

export const markRead = (conversationId: string): Promise<null> =>
  http.post<null>(`/chats/conversations/${encodeURIComponent(conversationId)}/read`);

export const toggleReaction = (conversationId: string, messageId: string, emoji: string): Promise<{ added: boolean }> =>
  http.post<{ added: boolean }>(
    `/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { emoji }
  );

export const searchChats = async (query: string): Promise<ChatSearchHit[]> => {
  const result = await http.get<ChatSearchResult>(`/chats/search?q=${encodeURIComponent(query)}`);
  return result.hits;
};
