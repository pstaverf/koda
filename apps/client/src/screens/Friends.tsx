import type { FriendHistory, FriendHistoryItem, FriendsOverview } from "@koda/shared/friends";
import { useMutation } from "@tanstack/react-query";
import { Check, Clock, History, MessageCircle, UserMinus, UserPlus, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  fetchFriendHistory,
  removeFriend,
  sendFriendRequest
} from "../api/friends.js";
import { openDm } from "../api/chats.js";
import { ApiError } from "../api/http.js";
import { Avatar } from "../components/Avatar.js";
import { GlassButton } from "../components/GlassButton.js";
import { GlassInput } from "../components/GlassInput.js";
import { GlassPanel } from "../components/GlassPanel.js";
import { Spinner } from "../components/Spinner.js";
import { paths } from "../routes.js";
import { errorText, strings, type ClientErrorCode } from "../strings.js";
import { useFriendsStore } from "../store/friends.js";
import { usePresenceStore } from "../store/presence.js";
import { toast } from "../store/toasts.js";

type Tab = "friends" | "requests" | "history";

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const historyDateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit"
});

const failureCode = (failure: Error): ClientErrorCode =>
  failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR";

const PresenceLine = ({ userId }: { userId: string }) => {
  const entry = usePresenceStore((state) => state.byUserId[userId]);
  const online = entry?.status === "online";
  const text = online ? strings.user.online : entry?.lastSeenText ?? strings.user.offline;
  return (
    <span className="friends-presence friends-presence-sm">
      <span className={["status-dot", online ? "is-online" : null].filter(Boolean).join(" ")} />
      {text}
    </span>
  );
};

type ActionInput = {
  run: () => Promise<unknown>;
  message: string;
};

export const Friends = () => {
  const navigate = useNavigate();
  const overview = useFriendsStore((state) => state.overview);
  const load = useFriendsStore((state) => state.load);
  const [tab, setTab] = useState<Tab>("friends");
  const [publicId, setPublicId] = useState("");
  const [history, setHistory] = useState<FriendHistory | null>(null);
  const [olderHistory, setOlderHistory] = useState<FriendHistoryItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);

  const reloadHistory = async (): Promise<void> => {
    const page = await fetchFriendHistory();
    setHistory(page);
    setOlderHistory([]);
  };

  useEffect(() => {
    void load().catch((failure: Error) => toast.error(errorText(failureCode(failure))));
    void reloadHistory().catch(() => undefined);
  }, [load]);

  const reload = async (): Promise<void> => {
    await load();
    await reloadHistory().catch(() => undefined);
  };

  const action = useMutation({
    mutationFn: (input: ActionInput) => input.run(),
    onSuccess: async (_result, input) => {
      toast.success(input.message);
      await reload();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const openChat = useMutation({
    mutationFn: (id: string) => openDm(id),
    onSuccess: (conversation) => navigate(`${paths.chats}?c=${encodeURIComponent(conversation.id)}`),
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const submitRequest = (): void => {
    const id = publicId.trim();
    if (id.length < 2) {
      return;
    }
    action.mutate({
      run: () => sendFriendRequest(id),
      message: strings.friends.requestSent
    });
    setPublicId("");
  };

  const loadMore = async (): Promise<void> => {
    if (history?.nextBefore === null || history?.nextBefore === undefined || loadingMore) {
      return;
    }
    setLoadingMore(true);
    try {
      const page = await fetchFriendHistory(history.nextBefore);
      setOlderHistory((current) => [...current, ...page.items]);
      setHistory({ items: history.items, nextBefore: page.nextBefore });
    } catch (failure) {
      toast.error(errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR"));
    } finally {
      setLoadingMore(false);
    }
  };

  const historyItems = [...(history?.items ?? []), ...olderHistory];
  const requestCount = overview?.incomingCount ?? 0;

  const rows = (data: FriendsOverview | null): ReactNode => {
    if (data === null) {
      return (
        <div className="friends-loading">
          <Spinner size={22} label={strings.common.loading} />
        </div>
      );
    }
    if (tab === "friends") {
      if (data.friends.length === 0) {
        return <p className="chat-section-empty">{strings.friends.emptyFriends}</p>;
      }
      return (
        <ul className="friends-list">
          {data.friends.map((item) => (
            <li key={item.user.id} className="friends-row">
              <button
                type="button"
                className="friends-person"
                onClick={() => navigate(paths.profileUser.replace(":publicId", encodeURIComponent(item.user.publicId)))}
              >
                <Avatar
                  name={item.user.displayName}
                  publicId={item.user.publicId}
                  url={item.user.avatarUrl}
                  size={44}
                />
                <span className="friends-person-text">
                  <span className="friends-name">{item.user.displayName}</span>
                  <span className="friends-meta">{strings.friends.since(dateFormat.format(new Date(item.friendsSince)))}</span>
                  <PresenceLine userId={item.user.id} />
                </span>
              </button>
              <div className="friends-actions">
                <GlassButton
                  size="sm"
                  icon={MessageCircle}
                  loading={openChat.isPending}
                  onClick={() => openChat.mutate(item.user.publicId)}
                >
                  {strings.friends.message}
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant="ghost"
                  icon={UserMinus}
                  onClick={() =>
                    action.mutate({
                      run: () => removeFriend(item.user.publicId),
                      message: strings.friends.removed
                    })
                  }
                >
                  {strings.friends.remove}
                </GlassButton>
              </div>
            </li>
          ))}
        </ul>
      );
    }
    if (tab === "requests") {
      return (
        <>
          <div className="friends-section">
            <h3 className="friends-section-title">{strings.friends.incoming}</h3>
            {data.incoming.length === 0 ? (
              <p className="chat-section-empty">{strings.friends.emptyIncoming}</p>
            ) : (
              <ul className="friends-list">
                {data.incoming.map((item) => (
                  <li key={item.user.id} className="friends-row">
                    <button
                      type="button"
                      className="friends-person"
                      onClick={() => navigate(paths.profileUser.replace(":publicId", encodeURIComponent(item.user.publicId)))}
                    >
                      <Avatar name={item.user.displayName} publicId={item.user.publicId} url={item.user.avatarUrl} size={44} />
                      <span className="friends-person-text">
                        <span className="friends-name">{item.user.displayName}</span>
                        <span className="friends-meta">{item.user.publicId}</span>
                        <PresenceLine userId={item.user.id} />
                      </span>
                    </button>
                    <div className="friends-actions">
                      <GlassButton
                        size="sm"
                        variant="primary"
                        icon={Check}
                        onClick={() =>
                          action.mutate({
                            run: () => acceptFriendRequest(item.user.publicId),
                            message: strings.friends.accepted
                          })
                        }
                      >
                        {strings.friends.accept}
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        variant="ghost"
                        icon={X}
                        onClick={() =>
                          action.mutate({
                            run: () => declineFriendRequest(item.user.publicId),
                            message: strings.friends.declined
                          })
                        }
                      >
                        {strings.friends.decline}
                      </GlassButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="friends-section">
            <h3 className="friends-section-title">{strings.friends.outgoing}</h3>
            {data.outgoing.length === 0 ? (
              <p className="chat-section-empty">{strings.friends.emptyOutgoing}</p>
            ) : (
              <ul className="friends-list">
                {data.outgoing.map((item) => (
                  <li key={item.user.id} className="friends-row">
                    <button
                      type="button"
                      className="friends-person"
                      onClick={() => navigate(paths.profileUser.replace(":publicId", encodeURIComponent(item.user.publicId)))}
                    >
                      <Avatar name={item.user.displayName} publicId={item.user.publicId} url={item.user.avatarUrl} size={44} />
                      <span className="friends-person-text">
                        <span className="friends-name">{item.user.displayName}</span>
                        <span className="friends-meta">{item.user.publicId}</span>
                        <PresenceLine userId={item.user.id} />
                      </span>
                    </button>
                    <div className="friends-actions">
                      <GlassButton
                        size="sm"
                        variant="ghost"
                        icon={X}
                        onClick={() =>
                          action.mutate({
                            run: () => cancelFriendRequest(item.user.publicId),
                            message: strings.friends.cancelled
                          })
                        }
                      >
                        {strings.friends.cancel}
                      </GlassButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      );
    }
    if (historyItems.length === 0) {
      return <p className="chat-section-empty">{strings.friends.emptyHistory}</p>;
    }
    return (
      <>
        <ul className="friends-list">
          {historyItems.map((item) => (
            <li key={item.id} className="friends-row">
              <button
                type="button"
                className="friends-person"
                onClick={() => navigate(paths.profileUser.replace(":publicId", encodeURIComponent(item.user.publicId)))}
              >
                <Avatar name={item.user.displayName} publicId={item.user.publicId} url={item.user.avatarUrl} size={40} />
                <span className="friends-person-text">
                  <span className="friends-name">{item.user.displayName}</span>
                  <span className="friends-meta">{strings.friends.events[item.type][item.direction]}</span>
                </span>
              </button>
              <time className="friends-history-time" dateTime={item.createdAt}>
                {historyDateFormat.format(new Date(item.createdAt))}
              </time>
            </li>
          ))}
        </ul>
        {history?.nextBefore === null || history?.nextBefore === undefined ? null : (
          <GlassButton variant="ghost" loading={loadingMore} onClick={() => void loadMore()}>
            {strings.friends.loadMore}
          </GlassButton>
        )}
      </>
    );
  };

  return (
    <div className="page friends-page">
      <header className="friends-head">
        <div>
          <h1 className="title-2">{strings.friends.title}</h1>
          <p className="text-secondary">{strings.friends.subtitle}</p>
        </div>
        <span className="friends-count">{overview?.friends.length ?? 0}</span>
      </header>

      <GlassPanel variant="strong" className="friends-add">
        <h2 className="title-3">{strings.friends.addTitle}</h2>
        <p className="text-secondary">{strings.friends.addHint}</p>
        <form
          className="friends-add-form"
          onSubmit={(event) => {
            event.preventDefault();
            submitRequest();
          }}
        >
          <GlassInput
            value={publicId}
            maxLength={10}
            placeholder={strings.friends.addPlaceholder}
            aria-label={strings.friends.addPlaceholder}
            onChange={(event) => setPublicId(event.target.value)}
          />
          <GlassButton
            type="submit"
            variant="primary"
            icon={UserPlus}
            loading={action.isPending}
            disabled={publicId.trim().length < 2}
          >
            {strings.friends.add}
          </GlassButton>
        </form>
      </GlassPanel>

      <div className="friends-tabs" role="tablist" aria-label={strings.friends.title}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "friends"}
          className={["friends-tab", tab === "friends" ? "is-active" : null].filter(Boolean).join(" ")}
          onClick={() => setTab("friends")}
        >
          <UserPlus size={16} aria-hidden="true" />
          {strings.friends.tabs.friends}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "requests"}
          className={["friends-tab", tab === "requests" ? "is-active" : null].filter(Boolean).join(" ")}
          onClick={() => setTab("requests")}
        >
          <Clock size={16} aria-hidden="true" />
          {strings.friends.tabs.requests}
          {requestCount > 0 ? <span className="friends-badge">{requestCount}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={["friends-tab", tab === "history" ? "is-active" : null].filter(Boolean).join(" ")}
          onClick={() => setTab("history")}
        >
          <History size={16} aria-hidden="true" />
          {strings.friends.tabs.history}
        </button>
      </div>

      <GlassPanel className="friends-panel">{rows(overview)}</GlassPanel>
    </div>
  );
};
