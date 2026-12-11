import type { PublicUser } from "@koda/shared/profile";
import { useSessionStore } from "./session.js";
import { generateE2eeKeyPair, commitmentFor, deriveSessionKey, computeEmojis, type E2eeKeyPair } from "../lib/e2ee.js";
import { wsCallSignalPayloadSchema, type WsCallSignalPayload } from "@koda/shared/ws";
import { create } from "zustand";
import { sendCallSignal } from "../ws/connection.js";
import { rtcConfiguration } from "../lib/rtcConfig.js";
import { toast } from "./toasts.js";

type CallStatus = "idle" | "outgoing" | "incoming" | "connecting" | "connected";

type CallState = {
  status: CallStatus;
  callId: string | null;
  conversationId: string | null;
  peerId: string | null;
  peerName: string | null;
  peerAvatar: string | null;
  kind: "voice" | "video";
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
  emojis: string[];
  secure: boolean;
  error: string | null;
  startCall: (peer: PublicUser, conversationId: string, kind: "voice" | "video") => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  handleSignal: (payload: unknown) => void;
};

let rtcConfig: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

let peerConnection: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let remoteStream: MediaStream | null = null;
let pendingOffer: RTCSessionDescriptionInit | null = null;
const pendingIce: RTCIceCandidateInit[] = [];
let currentCallId: string | null = null;
let e2eeKeyPair: E2eeKeyPair | null = null;
let remotePublicKeyRaw: Uint8Array | null = null;
let remoteCommitment: string | null = null;
let localCommitment: string | null = null;
let keySent = false;
let callTimeoutHandle: number | null = null;

const constraintsFor = (kind: "voice" | "video"): MediaStreamConstraints => ({
  audio: true,
  video: kind === "video" ? { facingMode: "user" } : false
});

const mediaErrorMessage = (error: unknown): string => {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") {
      return "Разрешите доступ к микрофону и камере в настройках браузера, затем повторите звонок";
    }
    if (error.name === "NotFoundError") {
      return "Микрофон или камера не найдены";
    }
    if (error.name === "NotReadableError") {
      return "Микрофон или камера заняты другим приложением";
    }
    if (error.name === "SecurityError") {
      return "Звонки доступны только по HTTPS";
    }
  }
  return error instanceof Error ? error.message : "Не удалось выполнить звонок";
};

const cleanup = (set: (partial: Partial<CallState>) => void): void => {
  peerConnection?.close();
  peerConnection = null;
  localStream?.getTracks().forEach((track) => track.stop());
  localStream = null;
  remoteStream?.getTracks().forEach((track) => track.stop());
  remoteStream = null;
  pendingOffer = null;
  pendingIce.length = 0;
  currentCallId = null;
  e2eeKeyPair = null;
  remotePublicKeyRaw = null;
  remoteCommitment = null;
  localCommitment = null;
  keySent = false;
  if (callTimeoutHandle !== null) {
    window.clearTimeout(callTimeoutHandle);
    callTimeoutHandle = null;
  }
  set({
    status: "idle",
    callId: null,
    conversationId: null,
    peerId: null,
    peerName: null,
    peerAvatar: null,
    localStream: null,
    remoteStream: null,
    muted: false,
    cameraOff: false,
    emojis: [],
    secure: false,
    error: null
  });
};

const sendSignal = (payload: WsCallSignalPayload): void => {
  sendCallSignal(payload);
};

const createPeerConnection = (
  peerId: string,
  callId: string,
  conversationId: string,
  kind: "voice" | "video",
  set: (partial: Partial<CallState>) => void
): RTCPeerConnection => {
  const connection = new RTCPeerConnection(rtcConfig);
  peerConnection = connection;

  connection.onicecandidate = (event) => {
    if (event.candidate !== null) {
      sendSignal({
        callId,
        conversationId,
        toUserId: peerId,
        kind,
        signal: { type: "ice", candidate: event.candidate.toJSON() }
      });
    }
  };

  connection.ontrack = (event) => {
    const stream = event.streams[0] ?? new MediaStream([event.track]);
    remoteStream = stream;
    set({ remoteStream: stream });
  };

  connection.onconnectionstatechange = () => {
    const state = connection.connectionState;
    if (state === "connected") {
      if (callTimeoutHandle !== null) {
        window.clearTimeout(callTimeoutHandle);
        callTimeoutHandle = null;
      }
      set({ status: "connected" });
    } else if (state === "failed" || state === "closed") {
      const stateSnapshot = useCallStore.getState();
      if (stateSnapshot.callId === callId) {
        endCallInternal(set);
      }
    }
  };

  return connection;
};

const endCallInternal = (set: (partial: Partial<CallState>) => void): void => {
  const state = useCallStore.getState();
  if (state.callId !== null && state.peerId !== null && state.conversationId !== null) {
    sendSignal({
      callId: state.callId,
      conversationId: state.conversationId,
      toUserId: state.peerId,
      kind: state.kind,
      signal: { type: "end" }
    });
  }
  cleanup(set);
};

const flushIce = async (connection: RTCPeerConnection): Promise<void> => {
  while (pendingIce.length > 0) {
    const candidate = pendingIce.shift();
    if (candidate !== undefined) {
      await connection.addIceCandidate(candidate).catch(() => undefined);
    }
  }
};

export const useCallStore = create<CallState>()((set, get) => ({
  status: "idle",
  callId: null,
  conversationId: null,
  peerId: null,
  peerName: null,
  peerAvatar: null,
  kind: "voice",
  localStream: null,
  remoteStream: null,
  muted: false,
  cameraOff: false,
  emojis: [],
  secure: false,
  error: null,

  startCall: async (peer, conversationId, kind) => {
    if (get().status !== "idle") {
      toast.error("Уже идёт звонок");
      return;
    }
    const callId = crypto.randomUUID();
    currentCallId = callId;
    set({
      status: "outgoing",
      callId,
      conversationId,
      peerId: peer.id,
      peerName: peer.displayName,
      peerAvatar: peer.avatarUrl ?? null,
      kind,
      error: null
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraintsFor(kind));
      localStream = stream;
      set({ localStream: stream });

      rtcConfig = await rtcConfiguration();
      const connection = createPeerConnection(peer.id, callId, conversationId, kind, set);
      stream.getTracks().forEach((track) => connection.addTrack(track, stream));

      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);

      e2eeKeyPair = await generateE2eeKeyPair();
      localCommitment = await commitmentFor(e2eeKeyPair.publicKeyRaw);

      const currentUser = useSessionStore.getState().user;
      const caller = currentUser?.displayName ? (currentUser as PublicUser) : undefined;
      sendSignal({
        callId,
        conversationId,
        toUserId: peer.id,
        kind,
        caller,
        signal: { type: "offer", sdp: offer.sdp ?? "" }
      });
      sendSignal({
        callId,
        conversationId,
        toUserId: peer.id,
        kind,
        signal: { type: "commit", commitment: localCommitment }
      });
      set({ status: "connecting" });
      callTimeoutHandle = window.setTimeout(() => {
        const current = useCallStore.getState();
        if (current.status !== "connected" && current.callId === callId) {
          endCallInternal(set);
          toast.error("Нет ответа");
        }
      }, 60000);
    } catch (error) {
      cleanup(set);
      toast.error(mediaErrorMessage(error));
    }
  },

  acceptCall: async () => {
    const state = get();
    if (state.status !== "incoming" || state.callId === null || state.peerId === null || state.conversationId === null || pendingOffer === null) {
      return;
    }
    const callId = state.callId;
    const peerId = state.peerId;
    const conversationId = state.conversationId;
    const kind = state.kind;

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraintsFor(kind));
      localStream = stream;
      set({ localStream: stream, status: "connecting" });

      rtcConfig = await rtcConfiguration();
      const connection = createPeerConnection(peerId, callId, conversationId, kind, set);
      stream.getTracks().forEach((track) => connection.addTrack(track, stream));

      await connection.setRemoteDescription(pendingOffer);
      await flushIce(connection);

      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);

      e2eeKeyPair = await generateE2eeKeyPair();
      localCommitment = await commitmentFor(e2eeKeyPair.publicKeyRaw);

      sendSignal({
        callId,
        conversationId,
        toUserId: peerId,
        kind,
        signal: { type: "answer", sdp: answer.sdp ?? "" }
      });
      sendSignal({
        callId,
        conversationId,
        toUserId: peerId,
        kind,
        signal: { type: "commit", commitment: localCommitment }
      });
      // callee reveals public key immediately
      sendSignal({
        callId,
        conversationId,
        toUserId: peerId,
        kind,
        signal: { type: "key", publicKey: btoa(String.fromCharCode(...e2eeKeyPair.publicKeyRaw)) }
      });
    } catch (error) {
      cleanup(set);
      toast.error(mediaErrorMessage(error));
    }
  },

  rejectCall: () => {
    const state = get();
    if (state.callId === null || state.peerId === null || state.conversationId === null) {
      cleanup(set);
      return;
    }
    sendSignal({
      callId: state.callId,
      conversationId: state.conversationId,
      toUserId: state.peerId,
      kind: state.kind,
      signal: { type: "reject" }
    });
    cleanup(set);
  },

  endCall: () => {
    endCallInternal(set);
  },

  toggleMute: () => {
    const next = !get().muted;
    localStream?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    set({ muted: next });
  },

  toggleCamera: () => {
    const next = !get().cameraOff;
    localStream?.getVideoTracks().forEach((track) => {
      track.enabled = !next;
    });
    set({ cameraOff: next });
  },

  handleSignal: async (payload: unknown) => {
    const parsed = wsCallSignalPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }
    const signal = parsed.data;
    const fromUserId = signal.fromUserId ?? signal.toUserId;
    const state = get();

    if (signal.signal.type === "offer") {
      if (state.status !== "idle") {
        sendSignal({
          callId: signal.callId,
          conversationId: signal.conversationId,
          toUserId: fromUserId,
          kind: signal.kind,
          signal: { type: "busy" }
        });
        return;
      }
      currentCallId = signal.callId;
      pendingOffer = { type: "offer", sdp: signal.signal.sdp };
      pendingIce.length = 0;
      set({
        status: "incoming",
        callId: signal.callId,
        conversationId: signal.conversationId,
        peerId: fromUserId,
        peerName: signal.caller?.displayName ?? state.peerName ?? "Собеседник",
        peerAvatar: signal.caller?.avatarUrl ?? state.peerAvatar ?? null,
        kind: signal.kind,
        error: null
      });
      callTimeoutHandle = window.setTimeout(() => {
        const current = useCallStore.getState();
        if (current.status === "incoming" && current.callId === signal.callId) {
          cleanup(set);
        }
      }, 60000);
      return;
    }

    if (signal.callId !== currentCallId) {
      return;
    }

    switch (signal.signal.type) {
      case "answer": {
        if (peerConnection === null) {
          return;
        }
        const answer: RTCSessionDescriptionInit = { type: "answer", sdp: signal.signal.sdp };
        void peerConnection.setRemoteDescription(answer).then(() => flushIce(peerConnection!)).catch(() => undefined);
        set({ status: "connecting" });
        break;
      }
      case "ice": {
        const candidate = signal.signal.candidate as RTCIceCandidateInit;
        if (peerConnection !== null && peerConnection.remoteDescription !== null) {
          void peerConnection.addIceCandidate(candidate).catch(() => undefined);
        } else {
          pendingIce.push(candidate);
        }
        break;
      }
      case "commit": {
        remoteCommitment = signal.signal.commitment;
        break;
      }
      case "key": {
        const raw = Uint8Array.from(atob(signal.signal.publicKey), (c) => c.charCodeAt(0));
        remotePublicKeyRaw = raw;
        const stateNow = get();
        // If we are callee, verify caller's key against commitment.
        if (remoteCommitment !== null && e2eeKeyPair !== null) {
          const hash = await (async () => {
            const { sha256Hex } = await import("@koda/shared/emojiFingerprint");
            return sha256Hex(raw);
          })();
          if (hash !== remoteCommitment) {
            cleanup(set);
            toast.error("Ключ собеседника не совпал: соединение не защищено");
            return;
          }
        }
        // If we are caller and haven't revealed yet, reveal now.
        if (e2eeKeyPair !== null && !keySent) {
          keySent = true;
          sendSignal({
            callId: stateNow.callId ?? signal.callId,
            conversationId: stateNow.conversationId ?? signal.conversationId,
            toUserId: stateNow.peerId ?? fromUserId,
            kind: stateNow.kind,
            signal: { type: "key", publicKey: btoa(String.fromCharCode(...e2eeKeyPair.publicKeyRaw)) }
          });
        }
        // Derive if possible.
        if (e2eeKeyPair !== null && remotePublicKeyRaw !== null) {
          try {
            const sessionKey = await deriveSessionKey(e2eeKeyPair.privateKey, remotePublicKeyRaw);
            const pubA = e2eeKeyPair.publicKeyRaw;
            const pubB = remotePublicKeyRaw;
            const emojis = await computeEmojis(sessionKey, pubA, pubB);
            set({ emojis, secure: true });
          } catch {
            toast.error("Не удалось установить защищённое соединение");
          }
        }
        break;
      }
      case "reject":
      case "busy":
      case "end": {
        cleanup(set);
        if (signal.signal.type === "busy") {
          toast.error("Собеседник занят");
        }
        break;
      }
      default:
        break;
    }
  }
}));
