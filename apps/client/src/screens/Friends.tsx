import type { FriendHistoryItem, FriendsOverview } from "@koda/shared/friends";
import type { PublicUser } from "@koda/shared/profile";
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

type HistoryPage = {
  items: FriendHistoryItem[];
  nextBefore: string | null;
};

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const historyDateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit"
});

const failureCode = (failure: Error): ClientErrorCode =>
  failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR";

const failText = (failure: unknown): string =>
  errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR");

const PresenceLine = ({ userId }: { userId: string }) => {
  const entry = usePresenceStore((state) => state.byUserId[userId]);
  const online = entry?.status === "online";
  return (
    <span className="friends-presence friends-presence-sm">
      <span className={["status-dot", online ? "is-online" : null].filter(Boolean).join(" ")} />
      {online ? strings.user.online : entry?.lastSeenText ?? strings.user.offline}
    </span>
  );
};

type PersonRowProps = {
  user: PublicUser;
  meta: string;
  onOpen: () => void;
  actions?: ReactNode;
  withPresence?: boolean;
};

const PersonRow = ({ user, meta, onOpen, actions, withPresence = true }: PersonRowProps) => (
  <li className="friends-row">
    <button type="button" className="friends-person" onClick={onOpen}>
      <Avatar name={user.displayName} publicId={user.publicId} url={user.avatarUrl} size={44} />
      <span className="friends-person-text">
        <span className="friends-name">{user.displayName}</span>
        <span className="friends-meta">{meta}</span>
        {withPresence ? <PresenceLine userId={user.id} /> : null}
      </span>
    </button>
    {actions === undefined ? null : <div className="friends-actions">{actions}</div>}
  </li>
);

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
  const [history, setHistory] = useState<HistoryPage>({ items: [], nextBefore: null });
  const [loadingMore, setLoadingMore] = useState(false);

  const reloadHistory = async (): Promise<void> => {
    const page = await fetchFriendHistory();
    setHistory({ items: page.items, nextBefore: page.nextBefore });
  };

  useEffect(() => {
    void load().catch((failure: Error) => toast.error(failText(failure)));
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
    onError: (failure: Error) => toast.error(failText(failure))
  });

  const addFriend = useMutation({
    mutationFn: (id: string) => sendFriendRequest(id),
    onSuccess: async () => {
      setPublicId("");
      toast.success(strings.friends.requestSent);
      await reload();
    },
    onError: (failure: Error) => toast.error(failText(failure))
  });

  const openChat = useMutation({
    mutationFn: (id: string) => openDm(id),
    onSuccess: (conversation) => navigate(`${paths.chats}?c=${encodeURIComponent(conversation.id)}`),
    onError: (failure: Error) => toast.error(failText(failure))
  });

  const loadMore = async (): Promise<void> => {
    if (history.nextBefore === null || loadingMore) {
      return;
    }
    setLoadingMore(true);
    try {
      const page = await fetchFriendHistory(history.nextBefore);
      setHistory((current) => ({ items: [...current.items, ...page.items], nextBefore: page.nextBefore }));
    } catch (failure) {
      toast.error(failText(failure));
    } finally {
      setLoadingMore(false);
    }
  };

  const openProfile = (user: PublicUser): void => {
    void navigate(paths.profileUser.replace(":publicId", encodeURIComponent(user.publicId)));
  };

  const runAction = (run: () => Promise<unknown>, message: string): void => action.mutate({ run, message });

  const friendsList = (data: FriendsOverview): ReactNode => {
    if (data.friends.length === 0) {
      return <p className="chat-section-empty">{strings.friends.emptyFriends}</p>;
    }
    return (
      <ul className="friends-list">
        {data.friends.map((item) => (
          <PersonRow
            key={item.user.id}
            user={item.user}
            meta={strings.friends.since(dateFormat.format(new Date(item.friendsSince)))}
            onOpen={() => openProfile(item.user)}
            actions={
              <>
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
                  onClick={() => runAction(() => removeFriend(item.user.publicId), strings.friends.removed)}
                >
                  {strings.friends.remove}
                </GlassButton>
              </>
            }
          />
        ))}
      </ul>
    );
  };

  const requestSection = (
    title: string,
    items: FriendsOverview["incoming"],
    empty: string,
    renderActions: (item: FriendsOverview["incoming"][number]) => ReactNode
  ): ReactNode => (
    <div className="friends-section">
      <h3 className="friends-section-title">{title}</h3>
      {items.length === 0 ? (
        <p className="chat-section-empty">{empty}</p>
      ) : (
        <ul className="friends-list">
          {items.map((item) => (
            <PersonRow
              key={item.user.id}
              user={item.user}
              meta={item.user.publicId}
              onOpen={() => openProfile(item.user)}
              actions={renderActions(item)}
            />
          ))}
        </ul>
      )}
    </div>
  );

  const requestsTab = (data: FriendsOverview): ReactNode => (
    <>
      {requestSection(strings.friends.incoming, data.incoming, strings.friends.emptyIncoming, (item) => (
        <>
          <GlassButton
            size="sm"
            variant="primary"
            icon={Check}
            onClick={() => runAction(() => acceptFriendRequest(item.user.publicId), strings.friends.accepted)}
          >
            {strings.friends.accept}
          </GlassButton>
          <GlassButton
            size="sm"
            variant="ghost"
            icon={X}
            onClick={() => runAction(() => declineFriendRequest(item.user.publicId), strings.friends.declined)}
          >
            {strings.friends.decline}
          </GlassButton>
        </>
      ))}
      {requestSection(strings.friends.outgoing, data.outgoing, strings.friends.emptyOutgoing, (item) => (
        <GlassButton
          size="sm"
          variant="ghost"
          icon={X}
          onClick={() => runAction(() => cancelFriendRequest(item.user.publicId), strings.friends.cancelled)}
        >
          {strings.friends.cancel}
        </GlassButton>
      ))}
    </>
  );

  const historyTab = (): ReactNode => {
    if (history.items.length === 0) {
      return <p className="chat-section-empty">{strings.friends.emptyHistory}</p>;
    }
    return (
      <>
        <ul className="friends-list">
          {history.items.map((item) => (
            <li key={item.id} className="friends-row">
              <button type="button" className="friends-person" onClick={() => openProfile(item.user)}>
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
        {history.nextBefore === null ? null : (
          <GlassButton variant="ghost" loading={loadingMore} onClick={() => void loadMore()}>
            {strings.friends.loadMore}
          </GlassButton>
        )}
      </>
    );
  };

  const content = (): ReactNode => {
    if (overview === null) {
      return (
        <div className="friends-loading">
          <Spinner size={22} label={strings.common.loading} />
        </div>
      );
    }
    if (tab === "friends") {
      return friendsList(overview);
    }
    if (tab === "requests") {
      return requestsTab(overview);
    }
    return historyTab();
  };

  const tabs: { id: Tab; label: string; icon: typeof UserPlus; badge?: number }[] = [
    { id: "friends", label: strings.friends.tabs.friends, icon: UserPlus },
    { id: "requests", label: strings.friends.tabs.requests, icon: Clock, badge: overview?.incomingCount ?? 0 },
    { id: "history", label: strings.friends.tabs.history, icon: History }
  ];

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
            const id = publicId.trim();
            if (id.length >= 2) {
              addFriend.mutate(id);
            }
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
            loading={addFriend.isPending}
            disabled={publicId.trim().length < 2}
          >
            {strings.friends.add}
          </GlassButton>
        </form>
      </GlassPanel>

      <div className="friends-tabs" role="tablist" aria-label={strings.friends.title}>
        {tabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={["friends-tab", tab === item.id ? "is-active" : null].filter(Boolean).join(" ")}
              onClick={() => setTab(item.id)}
            >
              <Icon size={16} aria-hidden="true" />
              {item.label}
              {(item.badge ?? 0) > 0 ? <span className="friends-badge">{item.badge}</span> : null}
            </button>
          );
        })}
      </div>

      <GlassPanel className="friends-panel">{content()}</GlassPanel>
    </div>
  );
};
