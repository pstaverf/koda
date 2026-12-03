import { create } from "zustand";

type ChatUiState = {
  activeConversationId: string | null;
  setActiveConversation: (conversationId: string | null) => void;
};

export const useChatUiStore = create<ChatUiState>()((set) => ({
  activeConversationId: null,
  setActiveConversation: (conversationId) => set({ activeConversationId: conversationId })
}));
