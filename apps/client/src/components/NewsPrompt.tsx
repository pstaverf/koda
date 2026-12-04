import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, X } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { fetchNewsChannel, subscribeNewsChannel } from "../api/chats.js";
import { ApiError } from "../api/http.js";
import { paths } from "../routes.js";
import { errorText, strings, type ClientErrorCode } from "../strings.js";
import { useSessionStore } from "../store/session.js";
import { toast } from "../store/toasts.js";

const dismissedKey = (publicId: string): string => `koda:news-prompt:${publicId}`;

const failureCode = (failure: Error): ClientErrorCode => (failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR");

export const NewsPrompt = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const publicId = useSessionStore((state) => state.user?.publicId ?? null);
  const [closed, setClosed] = useState(false);

  const news = useQuery({ queryKey: ["news"], queryFn: fetchNewsChannel, enabled: publicId !== null });

  const subscribe = useMutation({
    mutationFn: subscribeNewsChannel,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["news"] });
      await queryClient.invalidateQueries({ queryKey: ["chats"] });
      setClosed(true);
      toast.success(strings.news.subscribed);
      navigate(`${paths.chats}?c=${result.conversationId}`);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  if (publicId === null || closed || !pathname.startsWith(paths.chats)) {
    return null;
  }
  if (news.data === undefined || news.data === null || news.data.subscribed) {
    return null;
  }
  if (window.localStorage.getItem(dismissedKey(publicId)) === "1") {
    return null;
  }

  const dismiss = (remember: boolean): void => {
    if (remember) {
      window.localStorage.setItem(dismissedKey(publicId), "1");
    }
    setClosed(true);
  };

  return (
    <aside className="news-prompt glass-flat" aria-label={strings.news.promptTitle}>
      <span className="news-prompt-icon">
        <Megaphone size={20} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <div className="news-prompt-text">
        <strong>{strings.news.promptTitle}</strong>
        <span className="text-secondary">{strings.news.promptText}</span>
      </div>
      <div className="news-prompt-actions">
        <button type="button" className="news-prompt-open" disabled={subscribe.isPending} onClick={() => subscribe.mutate()}>
          {strings.news.open}
        </button>
        <button type="button" className="news-prompt-later" onClick={() => dismiss(true)}>
          {strings.news.later}
        </button>
      </div>
      <button type="button" className="news-prompt-close" aria-label={strings.common.close} onClick={() => dismiss(false)}>
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  );
};
