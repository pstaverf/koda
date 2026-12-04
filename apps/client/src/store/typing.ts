import { CHAT_TYPING_TTL_MS } from "@koda/shared/constants";
import type { PublicUser } from "@koda/shared/profile";
import type { WsTypingUpdatePayload } from "@koda/shared/ws";
import { create } from "zustand";
import { onSignOut } from "../api/http.js";

export type TypingEntry = {
  user: PublicUser;
};

type TypingState = {
  byConversation: Record<string, TypingEntry[]>;
  apply: (update: WsTypingUpdatePayload) => void;
  stop: (conversationId: string, userId: string) => void;
  clear: () => void;
};

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const timerKey = (conversationId: string, userId: string): string => `${conversationId}:${userId}`;

const clearTimers = (): void => {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
};

export const useTypingStore = create<TypingState>()((set, get) => {
  const stop = (conversationId: string, userId: string): void => {
    const timer = timers.get(timerKey(conversationId, userId));
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(timerKey(conversationId, userId));
    }
    const entries = get().byConversation[conversationId];
    if (entries === undefined) {
      return;
    }
    const next = entries.filter((entry) => entry.user.id !== userId);
    const byConversation = { ...get().byConversation };
    if (next.length === 0) {
      delete byConversation[conversationId];
    } else {
      byConversation[conversationId] = next;
    }
    set({ byConversation });
  };

  return {
    byConversation: {},
    apply: (update) => {
      const key = timerKey(update.conversationId, update.user.id);
      const existing = timers.get(key);
      if (existing !== undefined) {
        clearTimeout(existing);
      }
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          stop(update.conversationId, update.user.id);
        }, CHAT_TYPING_TTL_MS)
      );
      const entries = get().byConversation[update.conversationId] ?? [];
      const withoutUser = entries.filter((entry) => entry.user.id !== update.user.id);
      set({
        byConversation: {
          ...get().byConversation,
          [update.conversationId]: [{ user: update.user }, ...withoutUser]
        }
      });
    },
    stop,
    clear: () => {
      clearTimers();
      set({ byConversation: {} });
    }
  };
});

onSignOut(() => {
  useTypingStore.getState().clear();
});
