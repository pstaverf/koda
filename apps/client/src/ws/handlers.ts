import type { ChatMessage, ChatMessagesPage } from "@koda/shared/chats";
import {
  wsChatMessagePayloadSchema,
  wsChatMessageUpdatedPayloadSchema,
  wsEnvelopeSchema,
  wsFriendEventPayloadSchema,
  wsPresenceUpdatePayloadSchema,
  wsTypingUpdatePayloadSchema,
  wsCallSignalPayloadSchema,
  wsChatReactionPayloadSchema,
  wsVoicePeersPayloadSchema,
  wsVoiceParticipantPayloadSchema,
  wsVoiceSignalPayloadSchema
} from "@koda/shared/ws";
import { markRead } from "../api/chats.js";
import { queryClient } from "../lib/queryClient.js";
import { useChatUiStore } from "../store/chat.js";
import { useFriendsStore } from "../store/friends.js";
import { usePresenceStore } from "../store/presence.js";
import { useTypingStore } from "../store/typing.js";
import { useWsStore } from "./store.js";
import { useCallStore } from "../store/call.js";
import { useVoiceChannelStore } from "../store/voiceChannel.js";

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

const applyChatMessage = (message: ChatMessage): void => {
  useTypingStore.getState().stop(message.conversationId, message.author.id);
  const key = ["chat-messages", message.conversationId];
  queryClient.setQueryData<ChatMessagesPage>(key, (current) =>
    current === undefined || current.messages.some((item) => item.id === message.id)
      ? current
      : { ...current, messages: [...current.messages, message] }
  );
  void queryClient.invalidateQueries({ queryKey: ["chats"] });
  if (useChatUiStore.getState().activeConversationId === message.conversationId) {
    void markRead(message.conversationId).catch(() => undefined);
  }
};

export const handleServerMessage = (raw: string): void => {
  const envelope = wsEnvelopeSchema.safeParse(parseJson(raw));
  if (!envelope.success) {
    return;
  }
  const { type, payload } = envelope.data;
  switch (type) {
    case "auth:ok": {
      useWsStore.getState().setAuthenticated(true);
      useVoiceChannelStore.getState().rejoin();
      return;
    }
    case "presence:update": {
      const update = wsPresenceUpdatePayloadSchema.safeParse(payload);
      if (update.success) {
        usePresenceStore.getState().apply(update.data);
      }
      return;
    }
    case "friends:request_received": {
      const event = wsFriendEventPayloadSchema.safeParse(payload);
      if (event.success) {
        useFriendsStore.getState().requestReceived(event.data.user);
      }
      return;
    }
    case "friends:request_cancelled": {
      const event = wsFriendEventPayloadSchema.safeParse(payload);
      if (event.success) {
        useFriendsStore.getState().requestCancelled(event.data.user);
      }
      return;
    }
    case "friends:accepted": {
      const event = wsFriendEventPayloadSchema.safeParse(payload);
      if (event.success) {
        useFriendsStore.getState().accepted(event.data.user);
      }
      return;
    }
    case "friends:removed": {
      const event = wsFriendEventPayloadSchema.safeParse(payload);
      if (event.success) {
        useFriendsStore.getState().removed(event.data.user);
      }
      return;
    }
    case "chat:message": {
      const event = wsChatMessagePayloadSchema.safeParse(payload);
      if (!event.success) {
        return;
      }
      applyChatMessage(event.data.message);
      return;
    }
    case "chat:message:updated": {
      const event = wsChatMessageUpdatedPayloadSchema.safeParse(payload);
      if (event.success) {
        void queryClient.invalidateQueries({ queryKey: ["chat-messages", event.data.conversationId] });
        void queryClient.invalidateQueries({ queryKey: ["chat-pinned", event.data.conversationId] });
        void queryClient.invalidateQueries({ queryKey: ["chats"] });
        void queryClient.invalidateQueries({
          queryKey: ["chat-history", event.data.conversationId, event.data.messageId]
        });
      }
      return;
    }
    case "chat:typing": {
      const event = wsTypingUpdatePayloadSchema.safeParse(payload);
      if (event.success) {
        useTypingStore.getState().apply(event.data);
      }
      return;
    }
    case "chats:updated": {
      void queryClient.invalidateQueries({ queryKey: ["chats"] });
      return;
    }
    case "chat:reaction": {
      const event = wsChatReactionPayloadSchema.safeParse(payload);
      if (event.success) {
        void queryClient.invalidateQueries({ queryKey: ["chat-messages", event.data.conversationId] });
      }
      return;
    }
    case "call:signal": {
      const event = wsCallSignalPayloadSchema.safeParse(payload);
      if (event.success) {
        useCallStore.getState().handleSignal(event.data);
      }
      return;
    }
    case "voice:peers": {
      const event = wsVoicePeersPayloadSchema.safeParse(payload);
      if (event.success) {
        useVoiceChannelStore.getState().handlePeers(event.data);
      }
      return;
    }
    case "voice:joined": {
      const event = wsVoiceParticipantPayloadSchema.safeParse(payload);
      if (event.success) {
        useVoiceChannelStore.getState().handleJoined(event.data);
      }
      return;
    }
    case "voice:left": {
      const event = wsVoiceParticipantPayloadSchema.safeParse(payload);
      if (event.success) {
        useVoiceChannelStore.getState().handleLeft(event.data);
      }
      return;
    }
    case "voice:signal": {
      const event = wsVoiceSignalPayloadSchema.safeParse(payload);
      if (event.success) {
        useVoiceChannelStore.getState().handleSignal(event.data);
      }
      return;
    }
    default:
      return;
  }
};
