import type { ChatConversation, ChatMessage, ChatMessagesPage, ChatSearchHit } from "@koda/shared/chats";
import { CHAT_MESSAGE_MAX_LENGTH } from "@koda/shared/chats";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  AtSign,
  Check,
  Copy,
  Hash,
  LogIn,
  Megaphone,
  MessageCircle,
  Mic,
  MicOff,
  Paperclip,
  Phone,
  PhoneOff,
  Plus,
  Video,
  VideoOff,
  Search,
  SendHorizonal,
  Trash2,
  Users,
  X
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useSearchParams } from "react-router";
import { uploadChatMedia, uploadVoiceMessage } from "../api/media.js";
import {
  createChannel,
  createSpace,
  fetchChats,
  fetchMessages,
  joinSpace,
  markRead,
  openDm,
  searchChats,
  sendMessage,
  toggleReaction
} from "../api/chats.js";
import { ApiError } from "../api/http.js";
import { AdminBadge } from "../components/AdminBadge.js";
import { Avatar } from "../components/Avatar.js";
import { GlassButton } from "../components/GlassButton.js";
import { GlassInput } from "../components/GlassInput.js";
import { KodaLogo } from "../components/KodaLogo.js";
import { Modal } from "../components/Modal.js";
import { Spinner } from "../components/Spinner.js";
import { paths } from "../routes.js";
import { errorText, strings, type ClientErrorCode } from "../strings.js";
import { useChatUiStore } from "../store/chat.js";
import { usePresenceStore } from "../store/presence.js";
import { useSessionStore } from "../store/session.js";
import { useTypingStore } from "../store/typing.js";
import { useCallStore } from "../store/call.js";
import { toast } from "../store/toasts.js";
import { notifyTyping } from "../ws/connection.js";
import { useWsStore } from "../ws/store.js";

type Dialog = "space" | "channel" | "join" | "dm" | null;

const KodaMark3D = lazy(() => import("../components/KodaMark3D.js"));

const KodaMark = ({ height }: { height: number }) => (
  <Suspense fallback={<div className="mark-3d" style={{ height }} />}>
    <KodaMark3D height={height} />
  </Suspense>
);

const failureCode = (failure: Error): ClientErrorCode =>
  failure instanceof ApiError ? failure.code : "UNKNOWN_ERROR";

const timeFormat = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

const voiceDurationLabel = (durationMs: number | null): string => {
  const seconds = Math.max(0, Math.round((durationMs ?? 0) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

const dayLabel = (value: Date): string => {
  const now = new Date();
  const day = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (today.getTime() - day.getTime()) / 86400000;
  if (diff === 0) {
    return strings.chat.today;
  }
  if (diff === 1) {
    return strings.chat.yesterday;
  }
  return dateFormat.format(value);
};

const sameDay = (left: Date, right: Date): boolean =>
  left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢"];

const MessageRow = ({
  message,
  grouped,
  mine,
  onReact
}: {
  message: ChatMessage;
  grouped: boolean;
  mine: boolean;
  onReact: (messageId: string, emoji: string) => void;
}) => {
  const createdAt = new Date(message.createdAt);
  return (
    <article className={["chat-message", grouped ? "is-grouped" : null, mine ? "is-mine" : null].filter(Boolean).join(" ")}>
      {grouped ? (
        <span className="chat-message-gutter" />
      ) : (
        <Avatar name={message.author.displayName} publicId={message.author.publicId} url={message.author.avatarUrl} size={38} />
      )}
      <div className="chat-message-body">
        {grouped ? null : (
          <header className="chat-message-head">
            <span className="chat-message-author">
              {message.author.displayName}
              {message.author.isAdmin ? <AdminBadge /> : null}
            </span>
            <time dateTime={message.createdAt}>{timeFormat.format(createdAt)}</time>
          </header>
        )}
        {message.kind === "voice" && message.audioUrl !== null ? (
          <div className="chat-voice">
            <span className="chat-voice-icon" aria-hidden="true">🎙</span>
            <audio controls preload="metadata" src={message.audioUrl} />
            <span className="chat-voice-duration">{voiceDurationLabel(message.audioDurationMs)}</span>
          </div>
        ) : message.kind === "image" && message.mediaUrl !== null ? (
          <div className="chat-media">
            <img src={message.mediaUrl} alt="Фото" loading="lazy" />
          </div>
        ) : message.kind === "video" && message.mediaUrl !== null ? (
          <div className="chat-media">
            <video controls preload="metadata" src={message.mediaUrl} />
          </div>
        ) : (
          <p className="chat-message-text">{message.body}</p>
        )}
        {message.reactions.length > 0 ? (
          <div className="chat-reactions">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={["chat-reaction", reaction.mine ? "is-mine" : null].filter(Boolean).join(" ")}
                onClick={() => onReact(message.id, reaction.emoji)}
              >
                <span>{reaction.emoji}</span>
                <span>{reaction.count}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="chat-reaction-add">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="chat-reaction-quick"
              onClick={() => onReact(message.id, emoji)}
              aria-label={`Реакция ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </article>
  );
};

const Thread = ({ page, mineId, onReact }: { page: ChatMessagesPage; mineId: string; onReact: (messageId: string, emoji: string) => void }) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageCount = page.messages.length;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [page.conversation.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messageCount]);

  if (page.messages.length === 0) {
    return (
      <div className="chat-thread-empty">
        <KodaMark height={150} />
        <p className="text-secondary">{strings.chat.threadEmpty}</p>
      </div>
    );
  }

  return (
    <div className="chat-messages">
      {page.messages.map((message, index) => {
        const previous = page.messages[index - 1];
        const createdAt = new Date(message.createdAt);
        const grouped =
          previous !== undefined &&
          previous.author.id === message.author.id &&
          sameDay(new Date(previous.createdAt), createdAt) &&
          createdAt.getTime() - new Date(previous.createdAt).getTime() < 5 * 60 * 1000;
        const showDay = previous === undefined || !sameDay(new Date(previous.createdAt), createdAt);
        return (
          <div key={message.id}>
            {showDay ? <div className="chat-day">{dayLabel(createdAt)}</div> : null}
            <MessageRow message={message} grouped={grouped} mine={message.author.id === mineId} onReact={onReact} />
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
};

const EmptyChat = () => (
  <div className="chat-empty">
    <KodaMark height={220} />
    <h2 className="title-2">{strings.chat.emptyTitle}</h2>
    <p className="text-secondary">{strings.chat.emptyText}</p>
  </div>
);

type SearchPanelProps = {
  term: string;
  hits: readonly ChatSearchHit[];
  loading: boolean;
  onOpen: (conversationId: string) => void;
};

const SearchPanel = ({ term, hits, loading, onOpen }: SearchPanelProps) => (
  <div className="chat-search-results">
    <h2 className="title-3">{strings.chat.searchResults(term)}</h2>
    {loading ? (
      <Spinner size={22} label={strings.common.loading} />
    ) : hits.length === 0 ? (
      <p className="text-secondary">{strings.chat.searchEmpty}</p>
    ) : (
      <div className="chat-hit-list">
        {hits.map((hit) => (
          <button
            key={hit.message.id}
            type="button"
            className="chat-hit"
            onClick={() => onOpen(hit.conversation.id)}
          >
            <Avatar
              name={hit.message.author.displayName}
              publicId={hit.message.author.publicId}
              url={hit.message.author.avatarUrl}
              size={34}
            />
            <span className="chat-hit-text">
              <span className="chat-hit-head">
                <strong>{hit.message.author.displayName}</strong>
                <span className="text-tertiary">
                  {hit.conversation.kind === "channel" ? `#${hit.conversation.name}` : hit.conversation.name}
                </span>
                <time className="text-tertiary" dateTime={hit.message.createdAt}>
                  {timeFormat.format(new Date(hit.message.createdAt))}
                </time>
              </span>
              <span className="chat-hit-body">{hit.message.body}</span>
            </span>
          </button>
        ))}
      </div>
    )}
  </div>
);

export const Chats = () => {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const conversationId = params.get("c");
  const sessionUser = useSessionStore((state) => state.user);
  const setActiveConversation = useChatUiStore((state) => state.setActiveConversation);
  const [mode, setMode] = useState<"space" | "dm">("space");
  const [spaceChoice, setSpaceChoice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [spaceName, setSpaceName] = useState("");
  const [channelName, setChannelName] = useState("");
  const [invite, setInvite] = useState("");
  const [publicId, setPublicId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const [voicePending, setVoicePending] = useState(false);
  const [mediaPending, setMediaPending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const call = useCallStore();
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartedRef = useRef(0);
  const recordDiscardRef = useRef(false);
  const recordTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const chats = useQuery({ queryKey: ["chats"], queryFn: fetchChats });
  const spaces = chats.data?.spaces ?? [];
  const dms = chats.data?.dms ?? [];
  const newsChannel = chats.data?.news ?? null;
  const activeSpace = spaces.find((space) => space.id === spaceChoice) ?? spaces[0] ?? null;

  const messages = useQuery({
    queryKey: ["chat-messages", conversationId],
    queryFn: () => fetchMessages(conversationId ?? ""),
    enabled: conversationId !== null
  });

  const search = useQuery({
    queryKey: ["chat-search", searchTerm],
    queryFn: () => searchChats(searchTerm),
    enabled: searchTerm.length >= 2
  });

  useEffect(() => {
    setActiveConversation(conversationId);
    return () => setActiveConversation(null);
  }, [conversationId, setActiveConversation]);

  useEffect(() => {
    if (conversationId === null) {
      return;
    }
    void markRead(conversationId).then(() => queryClient.invalidateQueries({ queryKey: ["chats"] }));
  }, [conversationId, queryClient]);

  const activeConversation: ChatConversation | null = useMemo(() => {
    if (conversationId === null) {
      return null;
    }
    if (messages.data !== undefined) {
      return messages.data.conversation;
    }
    const dm = dms.find((item) => item.id === conversationId);
    if (dm !== undefined) {
      return {
        id: dm.id,
        kind: "dm",
        name: dm.user.displayName,
        topic: null,
        spaceId: null,
        spaceName: null,
        peer: dm.user
      };
    }
    for (const space of spaces) {
      const channel = space.channels.find((item) => item.id === conversationId);
      if (channel !== undefined) {
        return {
          id: channel.id,
          kind: "channel",
          name: channel.name,
          topic: channel.topic,
          spaceId: space.id,
          spaceName: space.name,
          peer: null
        };
      }
    }
    return null;
  }, [conversationId, messages.data, dms, spaces]);

  const peer = activeConversation?.kind === "dm" ? activeConversation.peer : null;
  const presence = usePresenceStore((state) => (peer === null ? undefined : state.byUserId[peer.id]));

  useEffect(() => {
    if (remoteVideoRef.current !== null) {
      remoteVideoRef.current.srcObject = call.remoteStream;
    }
  }, [call.remoteStream]);

  useEffect(() => {
    if (localVideoRef.current !== null) {
      localVideoRef.current.srcObject = call.localStream;
    }
  }, [call.localStream]);
  const typingByConversation = useTypingStore((state) => state.byConversation);
  const activeTypers = conversationId === null ? [] : typingByConversation[conversationId] ?? [];

  useEffect(() => {
    if (peer !== null) {
      useWsStore.getState().watch([peer.id]);
    }
  }, [peer]);

  const select = (id: string): void => {
    const next = new URLSearchParams(params);
    next.set("c", id);
    setParams(next, { replace: true });
    setSearchTerm("");
    setSearchInput("");
  };

  const clearSelection = (): void => {
    const next = new URLSearchParams(params);
    next.delete("c");
    setParams(next, { replace: true });
  };

  const afterConversationListChange = async (openId?: string): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ["chats"] });
    if (openId !== undefined) {
      select(openId);
    }
  };

  const createSpaceMutation = useMutation({
    mutationFn: () => createSpace(spaceName),
    onSuccess: async (space) => {
      setDialog(null);
      setSpaceName("");
      setMode("space");
      setSpaceChoice(space.id);
      toast.success(strings.chat.createdSpace);
      const first = space.channels[0];
      await afterConversationListChange(first?.id);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const createChannelMutation = useMutation({
    mutationFn: () => createChannel(activeSpace?.id ?? "", channelName),
    onSuccess: async (channel) => {
      setDialog(null);
      setChannelName("");
      toast.success(strings.chat.createdChannel);
      await afterConversationListChange(channel.id);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const joinSpaceMutation = useMutation({
    mutationFn: () => joinSpace(invite),
    onSuccess: async () => {
      setDialog(null);
      setInvite("");
      toast.success(strings.chat.joinedSpace);
      await afterConversationListChange();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const openDmMutation = useMutation({
    mutationFn: () => openDm(publicId),
    onSuccess: async (conversation) => {
      setDialog(null);
      setPublicId("");
      setMode("dm");
      toast.success(strings.chat.openDm);
      await afterConversationListChange(conversation.id);
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const send = useMutation({
    mutationFn: (payload: {
      body?: string;
      audioKey?: string;
      audioDurationMs?: number;
      mediaKey?: string;
      mediaKind?: "image" | "video";
    }) => sendMessage(conversationId ?? "", payload),
    onSuccess: (message) => {
      setDraft("");
      queryClient.setQueryData<ChatMessagesPage>(["chat-messages", message.conversationId], (current) =>
        current === undefined || current.messages.some((item) => item.id === message.id)
          ? current
          : { ...current, messages: [...current.messages, message] }
      );
      void queryClient.invalidateQueries({ queryKey: ["chats"] });
      textareaRef.current?.focus();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const submitMessage = (): void => {
    const body = draft.trim();
    if (body.length === 0 || conversationId === null || send.isPending) {
      return;
    }
    send.mutate({ body });
  };

  const stopRecordStream = (): void => {
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const uploadVoice = async (blob: Blob, durationMs: number): Promise<void> => {
    if (blob.size === 0) {
      return;
    }
    setVoicePending(true);
    try {
      const uploaded = await uploadVoiceMessage(blob);
      send.mutate({ audioKey: uploaded.audioKey, audioDurationMs: Math.min(durationMs, 300000) });
    } catch (failure) {
      toast.error(errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR"));
    } finally {
      setVoicePending(false);
    }
  };

  const startRecording = async (): Promise<void> => {
    if (recording || voicePending) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );
      const recorder = new MediaRecorder(stream, preferred === undefined ? undefined : { mimeType: preferred });
      recordChunksRef.current = [];
      recordDiscardRef.current = false;
      recordStartedRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        const duration = Date.now() - recordStartedRef.current;
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        stopRecordStream();
        if (recordDiscardRef.current || duration < 400 || chunks.length === 0) {
          setRecordMs(0);
          return;
        }
        void uploadVoice(new Blob(chunks, { type: recorder.mimeType }), duration);
        setRecordMs(0);
      };
      recorder.start(200);
      recorderRef.current = recorder;
      recordStreamRef.current = stream;
      setRecording(true);
      setRecordMs(0);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartedRef.current;
        setRecordMs(elapsed);
        if (elapsed >= 300000) {
          recorderRef.current?.stop();
          setRecording(false);
        }
      }, 200);
    } catch {
      toast.error(strings.chat.voiceDenied);
    }
  };

  const finishRecording = (discard: boolean): void => {
    recordDiscardRef.current = discard;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    setRecording(false);
    if (recorder !== null && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      stopRecordStream();
      setRecordMs(0);
    }
  };

  useEffect(
    () => () => {
      recordDiscardRef.current = true;
      const recorder = recorderRef.current;
      if (recorder !== null && recorder.state !== "inactive") {
        recorder.stop();
      }
      recordStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
      }
    },
    []
  );

  const copyInvite = async (): Promise<void> => {
    if (activeSpace === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(activeSpace.inviteCode);
      setCopied(true);
      toast.success(strings.chat.copied);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(strings.common.retry);
    }
  };

  const handleReact = (messageId: string, emoji: string): void => {
    if (conversationId === null) {
      return;
    }
    void toggleReaction(conversationId, messageId, emoji)
      .then(() => queryClient.invalidateQueries({ queryKey: ["chat-messages", conversationId] }))
      .catch(() => toast.error(strings.common.retry));
  };

  const handleFileChange = async (event: { target: { files: FileList | null } }): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined || conversationId === null) {
      return;
    }
    setMediaPending(true);
    try {
      const uploaded = await uploadChatMedia(file);
      const kind = file.type.startsWith("video/") ? "video" : "image";
      send.mutate({ mediaKey: uploaded.mediaKey, mediaKind: kind });
    } catch {
      toast.error(strings.common.retry);
    } finally {
      setMediaPending(false);
      if (fileInputRef.current !== null) {
        fileInputRef.current.value = "";
      }
    }
  };

  const currentChannels = activeSpace?.channels ?? [];
  const searching = searchTerm.length >= 2;
  const mineId = sessionUser?.id ?? "";
  const dmPeerOnline = presence?.status === "online";

  return (
    <div className={["chat-layout", conversationId !== null ? "has-conversation" : null].filter(Boolean).join(" ")}>

      <nav className="chat-rail glass-flat" aria-label={strings.chat.title}>
        <span className="chat-rail-brand">
          <KodaLogo size={34} />
        </span>
        <button
          type="button"
          className={["chat-rail-item", mode === "dm" ? "is-active" : null].filter(Boolean).join(" ")}
          title={strings.chat.directMessages}
          onClick={() => {
            setMode("dm");
            setDialog(null);
          }}
        >
          <MessageCircle size={22} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <span className="chat-rail-divider" />
        <div className="chat-rail-spaces">
          {newsChannel === null ? null : (
            <button
              type="button"
              className={["chat-rail-space", "is-news", newsChannel.id === conversationId ? "is-active" : null]
                .filter(Boolean)
                .join(" ")}
              title={newsChannel.name}
              onClick={() => select(newsChannel.id)}
            >
              <Megaphone size={19} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          {spaces.map((space) => (
            <button
              key={space.id}
              type="button"
              className={[
                "chat-rail-space",
                mode === "space" && activeSpace?.id === space.id ? "is-active" : null
              ]
                .filter(Boolean)
                .join(" ")}
              title={space.name}
              onClick={() => {
                setMode("space");
                setSpaceChoice(space.id);
              }}
            >
              {space.name.slice(0, 2).toUpperCase()}
            </button>
          ))}
          <button
            type="button"
            className="chat-rail-add"
            title={strings.chat.createSpace}
            onClick={() => setDialog("space")}
          >
            <Plus size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="chat-rail-add"
            title={strings.chat.joinSpace}
            onClick={() => setDialog("join")}
          >
            <LogIn size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="chat-rail-footer">
          {sessionUser === null ? null : (
            <NavLink to={paths.profile} title={strings.nav.profile} className="chat-rail-user">
              <Avatar
                name={sessionUser.displayName}
                publicId={sessionUser.publicId}
                url={sessionUser.avatarUrl}
                size={36}
              />
            </NavLink>
          )}
        </div>
      </nav>

      <aside className="chat-list glass-flat">
        <header className="chat-list-head">
          {mode === "space" ? (
            <>
              <div className="chat-list-title">
                <span className="text-tertiary text-mono">#{activeSpace?.inviteCode ?? "—"}</span>
                <h2 className="title-3">{activeSpace?.name ?? strings.chat.noSpaces}</h2>
              </div>
              <button
                type="button"
                className="chat-icon-button"
                title={strings.chat.createChannel}
                disabled={activeSpace === null}
                onClick={() => setDialog("channel")}
              >
                <Plus size={20} strokeWidth={2} aria-hidden="true" />
              </button>
            </>
          ) : (
            <div className="chat-list-title">
              <h2 className="title-3">{strings.chat.directMessages}</h2>
            </div>
          )}
          {mode === "space" && activeSpace !== null ? (
            <button type="button" className="chat-invite" onClick={() => void copyInvite()}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {activeSpace.inviteCode}
            </button>
          ) : null}
        </header>

        <div className="chat-search">
          <GlassInput
            icon={Search}
            value={searchInput}
            placeholder={strings.chat.search}
            aria-label={strings.chat.search}
            onChange={(event) => setSearchInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                setSearchTerm(searchInput.trim().length >= 2 ? searchInput.trim() : "");
              }
              if (event.key === "Escape") {
                setSearchInput("");
                setSearchTerm("");
              }
            }}
          />
        </div>

        <div className="chat-sections">
          {mode === "space" ? (
            <>
              <div className="chat-section-label">{strings.chat.channels}</div>
              {currentChannels.length === 0 ? (
                <p className="chat-section-empty">{strings.chat.noSpaces}</p>
              ) : (
                currentChannels.map((channel) => (
                  <button
                    key={channel.id}
                    type="button"
                    className={["chat-channel", channel.id === conversationId ? "is-active" : null]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => select(channel.id)}
                  >
                    <Hash size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span className="chat-channel-name">{channel.name}</span>
                    {channel.unreadCount > 0 ? <span className="chat-unread">{channel.unreadCount}</span> : null}
                  </button>
                ))
              )}
              <button
                type="button"
                className="chat-add-row"
                disabled={activeSpace === null}
                onClick={() => setDialog("channel")}
              >
                <Plus size={16} aria-hidden="true" />
                {strings.chat.createChannel}
              </button>
            </>
          ) : null}

          <div className="chat-section-label">{strings.chat.directMessages}</div>
          {dms.length === 0 ? <p className="chat-section-empty">{strings.chat.newDmHint}</p> : null}
          {dms.map((dm) => (
            <button
              key={dm.id}
              type="button"
              className={["chat-channel", dm.id === conversationId ? "is-active" : null].filter(Boolean).join(" ")}
              onClick={() => select(dm.id)}
            >
              <Avatar name={dm.user.displayName} publicId={dm.user.publicId} url={dm.user.avatarUrl} size={26} />
              <span className="chat-channel-name">{dm.user.displayName}</span>
              {(typingByConversation[dm.id]?.length ?? 0) > 0 ? (
                <span className="chat-typing">{strings.chat.typing}</span>
              ) : null}
              {dm.unreadCount > 0 ? <span className="chat-unread">{dm.unreadCount}</span> : null}
            </button>
          ))}
          <button type="button" className="chat-add-row" onClick={() => setDialog("dm")}>
            <Plus size={16} aria-hidden="true" />
            {strings.chat.newDm}
          </button>
        </div>
      </aside>

      <section className="chat-window glass-flat">
        {searching ? (
          <SearchPanel
            term={searchTerm}
            hits={search.data ?? []}
            loading={search.isPending}
            onOpen={(id) => select(id)}
          />
        ) : activeConversation === null ? (
          <EmptyChat />
        ) : (
          <>
            <header className="chat-window-head">
              <button type="button" className="chat-icon-button chat-back" onClick={clearSelection} aria-label={strings.chat.back}>
                <ArrowLeft size={20} aria-hidden="true" />
              </button>
              {activeConversation.kind === "channel" ? (
                <Hash size={22} strokeWidth={1.8} aria-hidden="true" />
              ) : peer === null ? (
                <AtSign size={22} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Avatar name={peer.displayName} publicId={peer.publicId} url={peer.avatarUrl} size={30} online={dmPeerOnline} />
              )}
              <div className="chat-window-title">
                <h1 className="title-3">{activeConversation.name}</h1>
                <span className="text-tertiary">
                  {activeConversation.kind === "channel"
                    ? activeConversation.topic ?? activeConversation.spaceName ?? ""
                    : activeTypers.length > 0
                      ? activeTypers.length === 1
                        ? strings.chat.typing
                        : strings.chat.typingMany
                      : dmPeerOnline
                        ? strings.user.online
                        : presence?.lastSeenText ?? strings.user.offline}
                </span>
              </div>
              {activeConversation.kind === "channel" && activeSpace !== null ? (
                <span className="chat-head-space">
                  <Users size={15} strokeWidth={1.8} aria-hidden="true" />
                  {activeConversation.spaceName ?? activeSpace.name}
                </span>
              ) : null}

              {activeConversation.kind === "dm" && peer !== null ? (
                <div className="chat-call-actions">
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label="Аудиозвонок"
                    title="Аудиозвонок"
                    disabled={call.status !== "idle" || conversationId === null}
                    onClick={() => {
                      if (conversationId !== null) {
                        void call.startCall(peer, conversationId, "voice");
                      }
                    }}
                  >
                    <Phone size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label="Видеозвонок"
                    title="Видеозвонок"
                    disabled={call.status !== "idle" || conversationId === null}
                    onClick={() => {
                      if (conversationId !== null) {
                        void call.startCall(peer, conversationId, "video");
                      }
                    }}
                  >
                    <Video size={18} aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {searchInput.length > 0 ? (
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label={strings.common.close}
                  onClick={() => {
                    setSearchInput("");
                    setSearchTerm("");
                  }}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              ) : null}
            </header>

            {messages.isPending ? (
              <div className="chat-loading">
                <Spinner size={24} label={strings.common.loading} />
              </div>
            ) : messages.data === undefined ? (
              <div className="chat-loading">
                <p className="text-secondary">{errorText("CHAT_NOT_FOUND")}</p>
              </div>
            ) : (
              <Thread page={messages.data} mineId={mineId} onReact={handleReact} />
            )}

            {recording ? (
              <div className="chat-composer chat-recorder">
                <span className="chat-recording-dot" aria-hidden="true" />
                <span className="chat-recording-time">{voiceDurationLabel(recordMs)}</span>
                <span className="chat-recording-label">{strings.chat.recording}</span>
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label={strings.common.cancel}
                  onClick={() => finishRecording(true)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
                <GlassButton
                  type="button"
                  variant="primary"
                  icon={SendHorizonal}
                  iconOnly
                  aria-label={strings.chat.sendVoice}
                  onClick={() => finishRecording(false)}
                />
              </div>
            ) : (
              <form
                className="chat-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitMessage();
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="chat-file-input"
                  onChange={(event) => void handleFileChange(event)}
                />
                {draft.trim().length === 0 ? (
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label="Прикрепить фото или видео"
                    title="Прикрепить фото или видео"
                    disabled={mediaPending || send.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip size={20} aria-hidden="true" />
                  </button>
                ) : null}
                {draft.trim().length === 0 ? (
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label={strings.chat.recordVoice}
                    title={strings.chat.recordVoice}
                    disabled={voicePending || send.isPending}
                    onClick={() => void startRecording()}
                  >
                    <Mic size={20} aria-hidden="true" />
                  </button>
                ) : null}
                <textarea
                  ref={textareaRef}
                  className="chat-composer-input"
                  rows={1}
                  maxLength={CHAT_MESSAGE_MAX_LENGTH}
                  placeholder={strings.chat.placeholder}
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    if (event.target.value.trim().length > 0 && conversationId !== null) {
                      notifyTyping(conversationId);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      submitMessage();
                    }
                  }}
                />
                <GlassButton
                  type="submit"
                  variant="primary"
                  icon={SendHorizonal}
                  iconOnly
                  aria-label={strings.chat.send}
                  disabled={draft.trim().length === 0}
                  loading={send.isPending || voicePending}
                />
              </form>
            )}
          </>
        )}
      </section>

      <Modal
        open={dialog === "space"}
        title={strings.chat.createSpace}
        onClose={() => setDialog(null)}
        footer={
          <GlassButton
            variant="primary"
            block
            loading={createSpaceMutation.isPending}
            disabled={spaceName.trim().length < 2}
            onClick={() => createSpaceMutation.mutate()}
          >
            {strings.common.continue}
          </GlassButton>
        }
      >
        <div className="chat-dialog">
          <p className="text-secondary">{strings.chat.createSpaceHint}</p>
          <GlassInput
            autoFocus
            value={spaceName}
            maxLength={48}
            placeholder={strings.chat.spaceNameLabel}
            aria-label={strings.chat.spaceNameLabel}
            onChange={(event) => setSpaceName(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === "channel"}
        title={strings.chat.createChannel}
        onClose={() => setDialog(null)}
        footer={
          <GlassButton
            variant="primary"
            block
            loading={createChannelMutation.isPending}
            disabled={channelName.trim().length === 0 || activeSpace === null}
            onClick={() => createChannelMutation.mutate()}
          >
            {strings.common.continue}
          </GlassButton>
        }
      >
        <div className="chat-dialog">
          <GlassInput
            autoFocus
            value={channelName}
            maxLength={32}
            placeholder={strings.chat.channelNameLabel}
            aria-label={strings.chat.channelNameLabel}
            onChange={(event) => setChannelName(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === "join"}
        title={strings.chat.joinSpace}
        onClose={() => setDialog(null)}
        footer={
          <GlassButton
            variant="primary"
            block
            loading={joinSpaceMutation.isPending}
            disabled={invite.trim().length < 4}
            onClick={() => joinSpaceMutation.mutate()}
          >
            {strings.chat.joinSpace}
          </GlassButton>
        }
      >
        <div className="chat-dialog">
          <p className="text-secondary">{strings.chat.joinSpaceHint}</p>
          <GlassInput
            autoFocus
            value={invite}
            placeholder={strings.chat.inviteLabel}
            aria-label={strings.chat.inviteLabel}
            onChange={(event) => setInvite(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={dialog === "dm"}
        title={strings.chat.newDm}
        onClose={() => setDialog(null)}
        footer={
          <GlassButton
            variant="primary"
            block
            loading={openDmMutation.isPending}
            disabled={publicId.trim().length < 2}
            onClick={() => openDmMutation.mutate()}
          >
            {strings.chat.newDm}
          </GlassButton>
        }
      >
        <div className="chat-dialog">
          <p className="text-secondary">{strings.chat.newDmHint}</p>
          <GlassInput
            autoFocus
            value={publicId}
            placeholder={strings.chat.publicIdLabel}
            aria-label={strings.chat.publicIdLabel}
            onChange={(event) => setPublicId(event.target.value)}
          />
        </div>
      </Modal>

      {call.status !== "idle" ? (
        <div className="call-overlay" role="dialog" aria-modal="true">
          {call.status === "incoming" ? (
            <div className="call-card">
              <Avatar name={call.peerName ?? "Собеседник"} publicId={call.peerId ?? ""} url={call.peerAvatar} size={72} />
              <h2 className="title-2">{call.peerName ?? "Собеседник"}</h2>
              <p className="text-secondary">Входящий {call.kind === "video" ? "видео" : "аудио"}звонок</p>
              <div className="call-actions">
                <button type="button" className="call-button call-button-danger" onClick={call.rejectCall}>
                  <PhoneOff size={20} aria-hidden="true" />
                </button>
                <button type="button" className="call-button call-button-success" onClick={() => void call.acceptCall()}>
                  <Phone size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="call-stage">
              <video ref={remoteVideoRef} className="call-remote" autoPlay playsInline />
              <video ref={localVideoRef} className="call-local" autoPlay playsInline muted />
              <div className="call-meta">
                <strong>{call.peerName ?? "Собеседник"}</strong>
                <span>{call.status === "connected" ? "Соединено" : call.status === "outgoing" ? "Вызов…" : "Соединение…"}</span>
              </div>
              <div className="call-controls">
                <button type="button" className="call-control" onClick={call.toggleMute} aria-label={call.muted ? "Включить микрофон" : "Выключить микрофон"}>
                  {call.muted ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
                </button>
                {call.kind === "video" ? (
                  <button type="button" className="call-control" onClick={call.toggleCamera} aria-label={call.cameraOff ? "Включить камеру" : "Выключить камеру"}>
                    {call.cameraOff ? <VideoOff size={20} aria-hidden="true" /> : <Video size={20} aria-hidden="true" />}
                  </button>
                ) : null}
                <button type="button" className="call-control call-control-danger" onClick={call.endCall} aria-label="Завершить звонок">
                  <PhoneOff size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
