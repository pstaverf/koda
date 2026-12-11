import type { ChatConversation, ChatMessage, ChatMessagesPage, ChatSearchHit, StickerId } from "@koda/shared/chats";
import { CHAT_MESSAGE_MAX_LENGTH, CHAT_STICKERS } from "@koda/shared/chats";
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
  Pencil,
  Phone,
  PhoneOff,
  Pin,
  PinOff,
  Plus,
  Reply,
  Settings,
  Shield,
  UserMinus,
  Video,
  VideoOff,
  Volume2,
  Search,
  SendHorizonal,
  Smile,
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
  createSpaceInvite,
  deleteSpace,
  editMessage,
  fetchChats,
  fetchMessageHistory,
  fetchMessages,
  fetchPinnedMessages,
  fetchSpaceInvites,
  fetchSpaceMembers,
  joinSpace,
  kickSpaceMember,
  markRead,
  openDm,
  pinMessage,
  revokeSpaceInvite,
  searchChats,
  sendMessage,
  setSpaceMemberRole,
  toggleReaction,
  transferSpaceOwnership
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
import { useVoiceChannelStore } from "../store/voiceChannel.js";
import { startVoiceRecording, stopVoice, type VoiceRecorderController } from "../lib/voice.js";
import { toast } from "../store/toasts.js";
import { notifyTyping } from "../ws/connection.js";
import { useWsStore } from "../ws/store.js";

type Dialog = "space" | "channel" | "join" | "dm" | "settings" | null;

const STICKER_ART: Record<StickerId, { emoji: string; label: string }> = {
  wave: { emoji: "👋", label: "Привет" },
  party: { emoji: "🎉", label: "Праздник" },
  heart: { emoji: "💖", label: "Любовь" },
  fire: { emoji: "🔥", label: "Огонь" },
  laugh: { emoji: "😂", label: "Смех" },
  cool: { emoji: "😎", label: "Круто" },
  sleep: { emoji: "😴", label: "Спокойной ночи" },
  rocket: { emoji: "🚀", label: "Поехали" },
  star: { emoji: "⭐", label: "Звезда" },
  coffee: { emoji: "☕", label: "Кофе" },
  cat: { emoji: "😺", label: "Кот" },
  fox: { emoji: "🦊", label: "Лис" }
};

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
const replyExcerpt = (message: ChatMessage): string => {
  if (message.kind === "sticker") {
    return "Стикер";
  }
  if (message.kind === "voice") {
    return "Голосовое сообщение";
  }
  if (message.kind === "image") {
    return "Фото";
  }
  if (message.kind === "video") {
    return "Видео";
  }
  return message.body;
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

const VoicePlayer = ({
  message,
  active,
  onActiveChange
}: {
  message: ChatMessage;
  active: boolean;
  onActiveChange: (active: boolean) => void;
}) => {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState((message.audioDurationMs ?? 0) / 1000);
  const [speed, setSpeed] = useState(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveform = message.audioWaveform ?? [];

  useEffect(() => {
    if (!active && playing) {
      audioRef.current?.pause();
      setPlaying(false);
    }
  }, [active, playing]);

  useEffect(() => {
    const audio = new Audio(message.audioUrl ?? "");
    audioRef.current = audio;
    audio.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    });
    audio.addEventListener("timeupdate", () => {
      setProgress(audio.currentTime);
    });
    audio.addEventListener("ended", () => {
      setPlaying(false);
      setProgress(0);
      onActiveChange(false);
    });
    return () => {
      audio.pause();
      audio.src = "";
    };
  }, [message.audioUrl, onActiveChange]);

  useEffect(() => {
    if (audioRef.current !== null) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const toggle = (): void => {
    const audio = audioRef.current;
    if (audio === null) {
      return;
    }
    if (playing) {
      audio.pause();
      setPlaying(false);
      onActiveChange(false);
    } else {
      onActiveChange(true);
      void audio.play();
      setPlaying(true);
    }
  };

  const seek = (event: { currentTarget: HTMLDivElement; clientX: number }): void => {
    const audio = audioRef.current;
    if (audio === null || duration <= 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setProgress(audio.currentTime);
  };

  const cycleSpeed = (): void => {
    setSpeed((current) => (current === 1 ? 1.5 : current === 1.5 ? 2 : 1));
  };

  return (
    <div className="chat-voice">
      <button type="button" className="chat-voice-play" onClick={toggle} aria-label={playing ? "Пауза" : "Воспроизвести"}>
        {playing ? "⏸" : "▶"}
      </button>
      <div className="chat-voice-wave" onClick={seek} role="slider" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={progress}>
        {(waveform.length > 0 ? waveform : new Array<number>(48).fill(0.2)).map((value, index) => {
          const threshold = duration > 0 ? progress / duration : 0;
          const filled = index / 48 <= threshold;
          return <span key={index} className={filled ? "is-filled" : undefined} style={{ height: `${Math.max(2, value * 28)}px` }} />;
        })}
      </div>
      <span className="chat-voice-time">
        {voiceDurationLabel(progress * 1000)} / {voiceDurationLabel(duration * 1000)}
      </span>
      <button type="button" className="chat-voice-speed" onClick={cycleSpeed}>
        {speed}x
      </button>
    </div>
  );
};

const MessageRow = ({
  message,
  grouped,
  mine,
  replyTarget,
  canPin,
  onReact,
  onReply,
  onPin,
  onEdit,
  onHistory,
  playingVoiceId,
  onPlayVoice
}: {
  message: ChatMessage;
  grouped: boolean;
  mine: boolean;
  replyTarget: ChatMessage | undefined;
  canPin: boolean;
  onReact: (messageId: string, emoji: string) => void;
  onReply: (message: ChatMessage) => void;
  onPin: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
  onHistory: (message: ChatMessage) => void;
  playingVoiceId: string | null;
  onPlayVoice: (id: string | null) => void;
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
        {message.replyToMessageId === null ? null : (
          <div className="chat-reply-quote">
            <Reply size={13} aria-hidden="true" />
            <div>
              <strong>{replyTarget?.author.displayName ?? "Сообщение"}</strong>
              <span>{replyTarget === undefined ? "Сообщение недоступно" : replyExcerpt(replyTarget)}</span>
            </div>
          </div>
        )}
        {message.kind === "voice" && message.audioUrl !== null ? (
          <VoicePlayer
            message={message}
            active={playingVoiceId === message.id}
            onActiveChange={(active) => onPlayVoice(active ? message.id : null)}
          />
        ) : message.kind === "image" && message.mediaUrl !== null ? (
          <div className="chat-media">
            <img src={message.mediaUrl} alt="Фото" loading="lazy" />
          </div>
        ) : message.kind === "video" && message.mediaUrl !== null ? (
          <div className="chat-media">
            <video controls preload="metadata" src={message.mediaUrl} />
          </div>
        ) : message.kind === "sticker" && message.stickerId !== null ? (
          STICKER_ART[message.stickerId] === undefined ? (
            <p className="chat-message-text">[стикер недоступен]</p>
          ) : (
            <div className="chat-sticker" role="img" aria-label={STICKER_ART[message.stickerId].label}>
              <span>{STICKER_ART[message.stickerId].emoji}</span>
            </div>
          )
        ) : (
          <div className="chat-message-text-wrap">
            <p className="chat-message-text">{message.body}</p>
            {message.editedAt === null ? null : (
              <button
                type="button"
                className="chat-edited-badge"
                title="Показать историю изменений"
                onClick={() => onHistory(message)}
              >
                изменено
              </button>
            )}
          </div>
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
        <div className="chat-message-actions">
          <button type="button" className="chat-action" aria-label="Ответить" title="Ответить" onClick={() => onReply(message)}>
            <Reply size={14} aria-hidden="true" />
          </button>
          {mine && message.kind === "text" ? (
            <button
              type="button"
              className="chat-action"
              aria-label="Изменить"
              title="Изменить"
              onClick={() => onEdit(message)}
            >
              <Pencil size={14} aria-hidden="true" />
            </button>
          ) : null}
          {canPin ? (
            <button
              type="button"
              className="chat-action"
              aria-label={message.pinnedAt === null ? "Закрепить" : "Открепить"}
              title={message.pinnedAt === null ? "Закрепить" : "Открепить"}
              onClick={() => onPin(message)}
            >
              {message.pinnedAt === null ? <Pin size={14} aria-hidden="true" /> : <PinOff size={14} aria-hidden="true" />}
            </button>
          ) : null}
        </div>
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

const Thread = ({
  page,
  mineId,
  onReact,
  onReply,
  onPin,
  onEdit,
  onHistory,
  canPin,
  playingVoiceId,
  onPlayVoice
}: {
  page: ChatMessagesPage;
  mineId: string;
  onReact: (messageId: string, emoji: string) => void;
  onReply: (message: ChatMessage) => void;
  onPin: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
  onHistory: (message: ChatMessage) => void;
  canPin: boolean;
  playingVoiceId: string | null;
  onPlayVoice: (id: string | null) => void;
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageCount = page.messages.length;
  const byId = new Map(page.messages.map((message) => [message.id, message]));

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
            <MessageRow
              message={message}
              grouped={grouped}
              mine={message.author.id === mineId}
              replyTarget={message.replyToMessageId === null ? undefined : byId.get(message.replyToMessageId)}
              canPin={canPin}
              onReact={onReact}
              onReply={onReply}
              onPin={onPin}
              onEdit={onEdit}
              onHistory={onHistory}
              playingVoiceId={playingVoiceId}
              onPlayVoice={onPlayVoice}
            />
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
  const [channelKind, setChannelKind] = useState<"text" | "voice">("text");
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const voiceChannel = useVoiceChannelStore();
  const [invite, setInvite] = useState("");
  const [publicId, setPublicId] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordMs, setRecordMs] = useState(0);
  const [recordWaveform, setRecordWaveform] = useState<number[]>([]);
  const [voicePending, setVoicePending] = useState(false);
  const [preview, setPreview] = useState<{ blob: Blob; durationMs: number; waveform: number[] } | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [historyMessage, setHistoryMessage] = useState<ChatMessage | null>(null);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"members" | "invites" | "danger">("members");
  const [inviteMaxUses, setInviteMaxUses] = useState("");
  const [inviteExpiryDays, setInviteExpiryDays] = useState("7");
  const [transferTo, setTransferTo] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const recorderControllerRef = useRef<VoiceRecorderController | null>(null);
  const [mediaPending, setMediaPending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const call = useCallStore();
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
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

  const membersQuery = useQuery({
    queryKey: ["space-members", activeSpace?.id],
    queryFn: () => fetchSpaceMembers(activeSpace?.id ?? ""),
    enabled: dialog === "settings" && activeSpace !== null
  });

  const pinnedQuery = useQuery({
    queryKey: ["chat-pinned", conversationId],
    queryFn: () => fetchPinnedMessages(conversationId ?? ""),
    enabled: conversationId !== null && pinnedOpen
  });

  const historyQuery = useQuery({
    queryKey: ["chat-history", conversationId, historyMessage?.id],
    queryFn: () => fetchMessageHistory(conversationId ?? "", historyMessage?.id ?? ""),
    enabled: conversationId !== null && historyMessage !== null
  });
  const historyFailure = historyQuery.error === null ? null : failureCode(historyQuery.error);

  const invitesQuery = useQuery({
    queryKey: ["space-invites", activeSpace?.id],
    queryFn: () => fetchSpaceInvites(activeSpace?.id ?? ""),
    enabled:
      dialog === "settings" && settingsTab === "invites" && activeSpace !== null && activeSpace.role !== "member"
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

  useEffect(() => {
    setReplyTo(null);
    setEditing(null);
    setHistoryMessage(null);
    setPinnedOpen(false);
  }, [conversationId]);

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
    mutationFn: () => createChannel(activeSpace?.id ?? "", channelName, channelKind),
    onSuccess: async (channel) => {
      setDialog(null);
      setChannelName("");
      setChannelKind("text");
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

  const editMutation = useMutation({
    mutationFn: (payload: { messageId: string; body: string }) =>
      editMessage(conversationId ?? "", payload.messageId, payload.body),
    onSuccess: async (message) => {
      setEditing(null);
      setDraft("");
      queryClient.setQueryData<ChatMessagesPage>(["chat-messages", message.conversationId], (current) =>
        current === undefined
          ? current
          : { ...current, messages: current.messages.map((item) => (item.id === message.id ? message : item)) }
      );
      await queryClient.invalidateQueries({ queryKey: ["chat-pinned", conversationId] });
      toast.success("Сообщение изменено");
      textareaRef.current?.focus();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const pinMutation = useMutation({
    mutationFn: (payload: { messageId: string; pinned: boolean }) =>
      pinMessage(conversationId ?? "", payload.messageId, payload.pinned),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["chat-messages", conversationId] });
      await queryClient.invalidateQueries({ queryKey: ["chat-pinned", conversationId] });
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const refreshSpace = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ["space-members", activeSpace?.id] });
    await queryClient.invalidateQueries({ queryKey: ["space-invites", activeSpace?.id] });
    await queryClient.invalidateQueries({ queryKey: ["chats"] });
  };

  const roleMutation = useMutation({
    mutationFn: (payload: { userId: string; role: "admin" | "member" }) =>
      setSpaceMemberRole(activeSpace?.id ?? "", payload.userId, payload.role),
    onSuccess: async () => {
      toast.success("Роль обновлена");
      await refreshSpace();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const kickMutation = useMutation({
    mutationFn: (userId: string) => kickSpaceMember(activeSpace?.id ?? "", userId),
    onSuccess: async () => {
      toast.success("Участник удалён");
      await refreshSpace();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const inviteCreateMutation = useMutation({
    mutationFn: () => {
      const days = Number(inviteExpiryDays);
      return createSpaceInvite(activeSpace?.id ?? "", {
        maxUses: inviteMaxUses.trim().length === 0 ? null : Number(inviteMaxUses),
        expiresAt: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null
      });
    },
    onSuccess: async (result) => {
      toast.success(`Приглашение ${result.code} создано`);
      setInviteMaxUses("");
      await refreshSpace();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const inviteRevokeMutation = useMutation({
    mutationFn: (code: string) => revokeSpaceInvite(activeSpace?.id ?? "", code),
    onSuccess: async () => {
      toast.success("Приглашение отозвано");
      await refreshSpace();
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const transferMutation = useMutation({
    mutationFn: () => transferSpaceOwnership(activeSpace?.id ?? "", transferTo),
    onSuccess: async () => {
      toast.success("Владение передано");
      setTransferTo("");
      setDialog(null);
      await queryClient.invalidateQueries({ queryKey: ["chats"] });
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const deleteSpaceMutation = useMutation({
    mutationFn: () => deleteSpace(activeSpace?.id ?? ""),
    onSuccess: async () => {
      toast.success("Пространство удалено");
      setDeleteConfirm("");
      setDialog(null);
      setSpaceChoice(null);
      clearSelection();
      await queryClient.invalidateQueries({ queryKey: ["chats"] });
    },
    onError: (failure: Error) => toast.error(errorText(failureCode(failure)))
  });

  const send = useMutation({
    mutationFn: (payload: {
      body?: string;
      audioKey?: string;
      audioDurationMs?: number;
      audioWaveform?: number[];
      replyToMessageId?: string;
      mediaKey?: string;
      mediaKind?: "image" | "video";
      stickerId?: string;
    }) => sendMessage(conversationId ?? "", payload),
    onSuccess: (message) => {
      setDraft("");
      setReplyTo(null);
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
    if (body.length === 0 || conversationId === null) {
      return;
    }
    if (editing !== null) {
      if (body === editing.body) {
        setEditing(null);
        setDraft("");
        return;
      }
      if (!editMutation.isPending) {
        editMutation.mutate({ messageId: editing.id, body });
      }
      return;
    }
    if (send.isPending) {
      return;
    }
    send.mutate(replyTo === null ? { body } : { body, replyToMessageId: replyTo.id });
  };

  const startEditing = (message: ChatMessage): void => {
    setEditing(message);
    setDraft(message.body);
    setReplyTo(null);
    setStickerOpen(false);
    textareaRef.current?.focus();
  };

  const cancelEditing = (): void => {
    setEditing(null);
    setDraft("");
  };

  const uploadVoice = async (blob: Blob, durationMs: number, waveform: number[]): Promise<void> => {
    if (blob.size === 0) {
      return;
    }
    setVoicePending(true);
    try {
      const uploaded = await uploadVoiceMessage(blob);
      send.mutate({ audioKey: uploaded.audioKey, audioDurationMs: Math.min(durationMs, 300000), audioWaveform: waveform });
      setPreview(null);
    } catch (failure) {
      toast.error(errorText(failure instanceof Error ? failureCode(failure) : "UNKNOWN_ERROR"));
    } finally {
      setVoicePending(false);
    }
  };

  const startRecording = (): void => {
    if (recording || voicePending || preview !== null) {
      return;
    }
    setRecording(true);
    setRecordMs(0);
    setRecordWaveform([]);
    startVoiceRecording({
      onTick: (ms) => setRecordMs(ms),
      onWaveform: (samples) => setRecordWaveform(samples),
      onReady: (controller) => {
        recorderControllerRef.current = controller;
      },
      onFinish: (result) => {
        recorderControllerRef.current = null;
        setRecording(false);
        setRecordMs(0);
        if (result !== null) {
          setPreview(result);
        }
      },
      onError: (error) => {
        recorderControllerRef.current = null;
        setRecording(false);
        setRecordMs(0);
        const name = error instanceof DOMException ? error.name : "";
        if (name === "NotAllowedError") {
          toast.error("Разрешите доступ к микрофону в настройках браузера");
        } else if (name === "NotFoundError") {
          toast.error("Микрофон не найден");
        } else {
          toast.error(strings.chat.voiceDenied);
        }
      }
    });
  };

  const cancelRecording = (): void => {
    recorderControllerRef.current?.cancel();
    recorderControllerRef.current = null;
    setRecording(false);
    setRecordMs(0);
    setRecordWaveform([]);
  };

  const stopRecording = (): void => {
    recorderControllerRef.current?.stop();
  };

  useEffect(
    () => () => {
      recorderControllerRef.current?.cancel();
      stopVoice();
    },
    []
  );

  const handlePin = (message: ChatMessage): void => {
    if (conversationId === null || pinMutation.isPending) {
      return;
    }
    pinMutation.mutate({ messageId: message.id, pinned: message.pinnedAt === null });
  };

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
    queryClient.setQueryData<ChatMessagesPage>(["chat-messages", conversationId], (current) => {
      if (current === undefined) {
        return current;
      }
      return {
        ...current,
        messages: current.messages.map((message) => {
          if (message.id !== messageId) {
            return message;
          }
          const existing = message.reactions.find((reaction) => reaction.emoji === emoji);
          if (existing !== undefined) {
            if (existing.mine) {
              const nextCount = existing.count - 1;
              return {
                ...message,
                reactions:
                  nextCount <= 0
                    ? message.reactions.filter((reaction) => reaction.emoji !== emoji)
                    : message.reactions.map((reaction) =>
                        reaction.emoji === emoji ? { ...reaction, count: nextCount, mine: false } : reaction
                      )
              };
            }
            return {
              ...message,
              reactions: message.reactions.map((reaction) =>
                reaction.emoji === emoji ? { ...reaction, count: reaction.count + 1, mine: true } : reaction
              )
            };
          }
          if (message.reactions.length >= 20) {
            return message;
          }
          return {
            ...message,
            reactions: [...message.reactions, { emoji, count: 1, mine: true }]
          };
        })
      };
    });
    void toggleReaction(conversationId, messageId, emoji)
      .catch(() => {
        toast.error(strings.common.retry);
        void queryClient.invalidateQueries({ queryKey: ["chat-messages", conversationId] });
      });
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
  const pinnedMessages = pinnedQuery.data ?? [];
  const loadedPinnedCount = messages.data?.messages.filter((message) => message.pinnedAt !== null).length ?? 0;
  const canPin =
    activeConversation?.kind === "dm" || activeSpace?.role === "owner" || activeSpace?.role === "admin";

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
              <div className="chat-list-actions">
                <button
                  type="button"
                  className="chat-icon-button"
                  title={strings.chat.createChannel}
                  disabled={activeSpace === null}
                  onClick={() => setDialog("channel")}
                >
                  <Plus size={20} strokeWidth={2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="chat-icon-button"
                  title="Настройки пространства"
                  disabled={activeSpace === null}
                  onClick={() => {
                    setSettingsTab("members");
                    setDialog("settings");
                  }}
                >
                  <Settings size={19} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </div>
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
                currentChannels.map((channel) =>
                  channel.kind === "voice" ? (
                    <button
                      key={channel.id}
                      type="button"
                      className={["chat-channel", "chat-channel-voice", voiceChannelId === channel.id ? "is-active" : null]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => setVoiceChannelId((current) => (current === channel.id ? null : channel.id))}
                    >
                      <Volume2 size={17} strokeWidth={1.8} aria-hidden="true" />
                      <span className="chat-channel-name">{channel.name}</span>
                    </button>
                  ) : (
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
                  )
                )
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

              {activeConversation.kind === "voice" ? null : (
                <button
                  type="button"
                  className={["chat-icon-button", pinnedOpen ? "is-active" : null].filter(Boolean).join(" ")}
                  aria-label="Закреплённые сообщения"
                  title="Закреплённые сообщения"
                  onClick={() => setPinnedOpen((open) => !open)}
                >
                  <Pin size={18} aria-hidden="true" />
                  {loadedPinnedCount > 0 ? <span className="chat-pin-count">{loadedPinnedCount}</span> : null}
                </button>
              )}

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

            {pinnedOpen ? (
              <div className="chat-pinned-panel">
                <header className="chat-pinned-head">
                  <Pin size={15} aria-hidden="true" />
                  <strong>Закреплённые сообщения</strong>
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label={strings.common.close}
                    onClick={() => setPinnedOpen(false)}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </header>
                {pinnedMessages.length === 0 ? (
                  <p className="chat-section-empty">Пока ничего не закреплено</p>
                ) : (
                  pinnedMessages.map((message) => (
                    <div key={message.id} className="chat-pinned-item">
                      <div>
                        <strong>{message.author.displayName}</strong>
                        <span>{replyExcerpt(message)}</span>
                      </div>
                      {canPin ? (
                        <button
                          type="button"
                          className="chat-action"
                          aria-label="Открепить"
                          onClick={() => handlePin(message)}
                        >
                          <PinOff size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {messages.isPending ? (
              <div className="chat-loading">
                <Spinner size={24} label={strings.common.loading} />
              </div>
            ) : messages.data === undefined ? (
              <div className="chat-loading">
                <p className="text-secondary">{errorText("CHAT_NOT_FOUND")}</p>
              </div>
            ) : (
              <Thread
                page={messages.data}
                mineId={mineId}
                onReact={handleReact}
                onReply={setReplyTo}
                onPin={handlePin}
                onEdit={startEditing}
                onHistory={setHistoryMessage}
                canPin={canPin}
                playingVoiceId={playingVoiceId}
                onPlayVoice={setPlayingVoiceId}
              />
            )}

            {stickerOpen ? (
              <div className="chat-sticker-picker" role="listbox" aria-label="Стикеры">
                {CHAT_STICKERS.map((stickerId) => (
                  <button
                    key={stickerId}
                    type="button"
                    className="chat-sticker-option"
                    aria-label={STICKER_ART[stickerId].label}
                    onClick={() => {
                      send.mutate({ stickerId });
                      setStickerOpen(false);
                    }}
                  >
                    <span>{STICKER_ART[stickerId].emoji}</span>
                    <small>{STICKER_ART[stickerId].label}</small>
                  </button>
                ))}
              </div>
            ) : null}

            {editing !== null ? (
              <div className="chat-reply-preview chat-edit-preview">
                <Pencil size={15} aria-hidden="true" />
                <div>
                  <strong>Редактирование</strong>
                  <span>{editing.body}</span>
                </div>
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label="Отменить редактирование"
                  onClick={cancelEditing}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {replyTo !== null ? (
              <div className="chat-reply-preview">
                <Reply size={15} aria-hidden="true" />
                <div>
                  <strong>{replyTo.author.displayName}</strong>
                  <span>{replyExcerpt(replyTo)}</span>
                </div>
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label="Отменить ответ"
                  onClick={() => setReplyTo(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {recording ? (
              <div className="chat-composer chat-recorder">
                <span className="chat-recording-dot" aria-hidden="true" />
                <span className="chat-recording-time">{voiceDurationLabel(recordMs)}</span>
                <div className="chat-recording-wave">
                  {recordWaveform.map((value, index) => (
                    <span key={index} style={{ height: `${Math.max(2, value * 24)}px` }} />
                  ))}
                </div>
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label={strings.common.cancel}
                  onClick={cancelRecording}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
                <GlassButton
                  type="button"
                  variant="primary"
                  icon={SendHorizonal}
                  iconOnly
                  aria-label={strings.chat.sendVoice}
                  onClick={stopRecording}
                />
              </div>
            ) : preview !== null ? (
              <div className="chat-composer chat-recorder">
                <span className="chat-recording-time">{voiceDurationLabel(preview.durationMs)}</span>
                <div className="chat-recording-wave">
                  {preview.waveform.map((value, index) => (
                    <span key={index} style={{ height: `${Math.max(2, value * 24)}px` }} />
                  ))}
                </div>
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label={strings.common.cancel}
                  onClick={() => setPreview(null)}
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
                <GlassButton
                  type="button"
                  variant="primary"
                  icon={SendHorizonal}
                  iconOnly
                  aria-label={strings.chat.sendVoice}
                  loading={voicePending}
                  onClick={() => void uploadVoice(preview.blob, preview.durationMs, preview.waveform)}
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
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label="Стикеры"
                  title="Стикеры"
                  aria-expanded={stickerOpen}
                  disabled={send.isPending}
                  onClick={() => setStickerOpen((open) => !open)}
                >
                  <Smile size={20} aria-hidden="true" />
                </button>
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
                  placeholder={editing === null ? strings.chat.placeholder : "Изменить сообщение…"}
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
                  loading={send.isPending || editMutation.isPending || voicePending}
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
          <div className="chat-channel-kind">
            <button
              type="button"
              className={channelKind === "text" ? "is-active" : ""}
              onClick={() => setChannelKind("text")}
            >
              Текстовый
            </button>
            <button
              type="button"
              className={channelKind === "voice" ? "is-active" : ""}
              onClick={() => setChannelKind("voice")}
            >
              Голосовой
            </button>
          </div>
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

      <Modal
        open={historyMessage !== null}
        title="История изменений"
        onClose={() => setHistoryMessage(null)}
      >
        <div className="chat-history">
          {historyFailure !== null ? (
            <p className="text-secondary">{errorText(historyFailure)}</p>
          ) : historyQuery.isPending ? (
            <Spinner size={20} label={strings.common.loading} />
          ) : (historyQuery.data?.history ?? []).length === 0 ? (
            <p className="text-secondary">Предыдущих версий нет</p>
          ) : (
            (historyQuery.data?.history ?? []).map((version, index) => {
              const versions = historyQuery.data?.history.length ?? 0;
              return (
                <div key={index} className="chat-history-item">
                  <span className="text-tertiary">
                    {index === 0 ? "Предыдущая версия" : `Версия ${versions - index}`}
                  </span>
                  <p>{version}</p>
                </div>
              );
            })
          )}
          {historyFailure === null ? (
            <div className="chat-history-item is-current">
              <span className="text-tertiary">Текущая версия</span>
              <p>{historyQuery.data?.message.body ?? historyMessage?.body ?? ""}</p>
            </div>
          ) : null}
        </div>
      </Modal>

      {activeSpace === null ? null : (
        <Modal
          open={dialog === "settings"}
          title={`Пространство «${activeSpace.name}»`}
          onClose={() => setDialog(null)}
        >
          <div className="space-settings">
            <div className="chat-channel-kind space-settings-tabs">
              <button
                type="button"
                className={settingsTab === "members" ? "is-active" : ""}
                onClick={() => setSettingsTab("members")}
              >
                Участники
              </button>
              <button
                type="button"
                className={settingsTab === "invites" ? "is-active" : ""}
                onClick={() => setSettingsTab("invites")}
              >
                Приглашения
              </button>
              <button
                type="button"
                className={settingsTab === "danger" ? "is-active" : ""}
                onClick={() => setSettingsTab("danger")}
              >
                Опасная зона
              </button>
            </div>

            {settingsTab === "members" ? (
              <div className="space-settings-list">
                {membersQuery.isPending ? (
                  <Spinner size={20} label={strings.common.loading} />
                ) : (
                  (membersQuery.data ?? []).map((member) => (
                    <div key={member.userId} className="space-member-row">
                      <Avatar
                        name={member.user.displayName}
                        publicId={member.user.publicId}
                        url={member.user.avatarUrl}
                        size={32}
                      />
                      <div className="space-member-info">
                        <strong>{member.user.displayName}</strong>
                        <span className="text-tertiary">#{member.user.publicId}</span>
                      </div>
                      {member.role === "owner" ? (
                        <span className="space-role-badge is-owner">
                          <Shield size={13} aria-hidden="true" />
                          Владелец
                        </span>
                      ) : activeSpace.role === "owner" ? (
                        <>
                          <select
                            className="space-role-select"
                            value={member.role}
                            aria-label={`Роль ${member.user.displayName}`}
                            onChange={(event) =>
                              roleMutation.mutate({
                                userId: member.userId,
                                role: event.target.value === "admin" ? "admin" : "member"
                              })
                            }
                          >
                            <option value="member">Участник</option>
                            <option value="admin">Админ</option>
                          </select>
                          <button
                            type="button"
                            className="chat-action is-danger"
                            aria-label="Удалить участника"
                            disabled={kickMutation.isPending}
                            onClick={() => {
                              if (window.confirm(`Удалить ${member.user.displayName} из пространства?`)) {
                                kickMutation.mutate(member.userId);
                              }
                            }}
                          >
                            <UserMinus size={15} aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <span className="space-role-badge">{member.role === "admin" ? "Админ" : "Участник"}</span>
                      )}
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {settingsTab === "invites" ? (
              activeSpace.role === "member" ? (
                <p className="text-secondary">Создавать приглашения могут владелец и админы.</p>
              ) : (
                <div className="space-settings-list">
                  <div className="space-invite-form">
                    <GlassInput
                      value={inviteMaxUses}
                      inputMode="numeric"
                      placeholder="Лимит использований"
                      aria-label="Лимит использований"
                      onChange={(event) => setInviteMaxUses(event.target.value.replace(/[^0-9]/g, ""))}
                    />
                    <select
                      className="space-role-select"
                      value={inviteExpiryDays}
                      aria-label="Срок действия"
                      onChange={(event) => setInviteExpiryDays(event.target.value)}
                    >
                      <option value="1">1 день</option>
                      <option value="7">7 дней</option>
                      <option value="30">30 дней</option>
                      <option value="0">Бессрочно</option>
                    </select>
                    <GlassButton
                      variant="primary"
                      loading={inviteCreateMutation.isPending}
                      onClick={() => inviteCreateMutation.mutate()}
                    >
                      Создать
                    </GlassButton>
                  </div>
                  <p className="text-tertiary">Пустой лимит — без ограничения использований.</p>
                  <button type="button" className="chat-invite" onClick={() => void copyInvite()}>
                    <Copy size={14} aria-hidden="true" />
                    Постоянный код: {activeSpace.inviteCode}
                  </button>
                  {invitesQuery.isPending ? (
                    <Spinner size={20} label={strings.common.loading} />
                  ) : (invitesQuery.data ?? []).length === 0 ? (
                    <p className="chat-section-empty">Одноразовых приглашений пока нет</p>
                  ) : (
                    (invitesQuery.data ?? []).map((invite) => {
                      const expired = invite.expiresAt !== null && new Date(invite.expiresAt).getTime() <= Date.now();
                      const exhausted = invite.maxUses !== null && invite.uses >= invite.maxUses;
                      return (
                        <div key={invite.code} className="space-invite-row">
                          <span className="text-mono">{invite.code}</span>
                          <span className="text-tertiary">
                            {invite.uses}
                            {invite.maxUses === null ? "" : ` / ${invite.maxUses}`} исп.
                            {expired
                              ? " · истёк"
                              : invite.expiresAt === null
                                ? ""
                                : ` · до ${dateFormat.format(new Date(invite.expiresAt))}`}
                            {exhausted ? " · использован" : ""}
                          </span>
                          <button
                            type="button"
                            className="chat-action is-danger"
                            aria-label="Отозвать приглашение"
                            disabled={inviteRevokeMutation.isPending}
                            onClick={() => inviteRevokeMutation.mutate(invite.code)}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )
            ) : null}

            {settingsTab === "danger" ? (
              <div className="space-settings-list">
                <section className="space-danger-block">
                  <h3 className="title-3">Передача владения</h3>
                  <p className="text-secondary">Владелец сможет управлять ролями и удалить пространство.</p>
                  {activeSpace.role !== "owner" ? (
                    <p className="text-tertiary">Доступно только владельцу.</p>
                  ) : (
                    <div className="space-invite-form">
                      <select
                        className="space-role-select"
                        value={transferTo}
                        aria-label="Новый владелец"
                        onChange={(event) => setTransferTo(event.target.value)}
                      >
                        <option value="">Выберите участника</option>
                        {(membersQuery.data ?? [])
                          .filter((member) => member.role !== "owner")
                          .map((member) => (
                            <option key={member.userId} value={member.userId}>
                              {member.user.displayName}
                            </option>
                          ))}
                      </select>
                      <GlassButton
                        variant="danger"
                        loading={transferMutation.isPending}
                        disabled={transferTo.length === 0}
                        onClick={() => {
                          if (window.confirm("Передать владение пространством выбранному участнику?")) {
                            transferMutation.mutate();
                          }
                        }}
                      >
                        Передать
                      </GlassButton>
                    </div>
                  )}
                </section>
                <section className="space-danger-block">
                  <h3 className="title-3">Удаление пространства</h3>
                  <p className="text-secondary">Удалятся все каналы, сообщения и приглашения. Действие необратимо.</p>
                  {activeSpace.role !== "owner" ? (
                    <p className="text-tertiary">Доступно только владельцу.</p>
                  ) : (
                    <div className="space-invite-form">
                      <GlassInput
                        value={deleteConfirm}
                        placeholder={`Введите «${activeSpace.name}»`}
                        aria-label="Подтверждение удаления"
                        onChange={(event) => setDeleteConfirm(event.target.value)}
                      />
                      <GlassButton
                        variant="danger"
                        loading={deleteSpaceMutation.isPending}
                        disabled={deleteConfirm.trim() !== activeSpace.name}
                        onClick={() => deleteSpaceMutation.mutate()}
                      >
                        Удалить пространство
                      </GlassButton>
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </Modal>
      )}

      {voiceChannelId !== null ? (
        <div className="voice-channel-bar">
          <Volume2 size={18} aria-hidden="true" />
          <span>{currentChannels.find((c) => c.id === voiceChannelId)?.name ?? "Голосовой канал"}</span>
          {voiceChannel.joined && voiceChannel.conversationId === voiceChannelId ? (
            <>
              <span className="voice-channel-count">
                {voiceChannel.participants.map((participant) => participant.displayName).join(", ")}
              </span>
              <button
                type="button"
                className={["chat-icon-button", voiceChannel.muted ? "is-muted" : null].filter(Boolean).join(" ")}
                aria-label={voiceChannel.muted ? "Включить микрофон" : "Выключить микрофон"}
                onClick={() => voiceChannel.toggleMute()}
              >
                {voiceChannel.muted ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
              </button>
              <button type="button" className="chat-icon-button" aria-label="Покинуть канал" onClick={() => voiceChannel.leave()}>
                <PhoneOff size={18} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <span className="text-tertiary">Не подключено</span>
              <GlassButton
                type="button"
                variant="primary"
                loading={voiceChannel.joining}
                disabled={sessionUser === null}
                onClick={() => {
                  if (sessionUser !== null) {
                    void voiceChannel.join(voiceChannelId, {
                      id: sessionUser.id,
                      publicId: sessionUser.publicId,
                      displayName: sessionUser.displayName ?? sessionUser.publicId,
                      avatarUrl: sessionUser.avatarUrl,
                      bio: sessionUser.bio,
                      bannerUrl: sessionUser.bannerUrl,
                      bannerStyle: sessionUser.bannerStyle,
                      isAdmin: sessionUser.isAdmin
                    });
                  }
                }}
              >
                Подключиться
              </GlassButton>
            </>
          )}
          <button
            type="button"
            className="chat-icon-button"
            aria-label="Закрыть"
            onClick={() => {
              if (voiceChannel.conversationId === voiceChannelId) {
                voiceChannel.leave();
              }
              setVoiceChannelId(null);
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      ) : null}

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
                {call.secure && call.emojis.length > 0 ? (
                  <span className="call-secure">
                    🔒 {call.emojis.join(" ")}
                  </span>
                ) : null}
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
