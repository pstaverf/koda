import type { PublicUser } from "@koda/shared/profile";
import type { WsVoiceParticipantPayload, WsVoicePeersPayload, WsVoiceSignalPayload } from "@koda/shared/ws";
import { create } from "zustand";
import { rtcConfiguration } from "../lib/rtcConfig.js";
import { sendVoiceJoin, sendVoiceLeave, sendVoiceSignal } from "../ws/connection.js";

type VoiceChannelState = {
  conversationId: string | null;
  joined: boolean;
  joining: boolean;
  muted: boolean;
  participants: PublicUser[];
  localStream: MediaStream | null;
  error: string | null;
  join: (conversationId: string, currentUser: PublicUser) => Promise<void>;
  rejoin: () => void;
  leave: () => void;
  toggleMute: () => void;
  handlePeers: (payload: WsVoicePeersPayload) => void;
  handleJoined: (payload: WsVoiceParticipantPayload) => void;
  handleLeft: (payload: WsVoiceParticipantPayload) => void;
  handleSignal: (payload: WsVoiceSignalPayload) => void;
};

let rtcConfig: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

const connections = new Map<string, RTCPeerConnection>();
const pendingIce = new Map<string, RTCIceCandidateInit[]>();
let localStream: MediaStream | null = null;
let currentConversationId: string | null = null;

const closeConnections = (): void => {
  for (const connection of connections.values()) {
    connection.close();
  }
  connections.clear();
  pendingIce.clear();
};

const ensureConnection = (peerId: string, set: (partial: Partial<VoiceChannelState>) => void): RTCPeerConnection => {
  const existing = connections.get(peerId);
  if (existing !== undefined) {
    return existing;
  }
  const connection = new RTCPeerConnection(rtcConfig);
  connections.set(peerId, connection);
  if (localStream !== null) {
    for (const track of localStream.getTracks()) {
      connection.addTrack(track, localStream);
    }
  }
  connection.onicecandidate = (event) => {
    if (event.candidate !== null && currentConversationId !== null) {
      sendVoiceSignal({
        conversationId: currentConversationId,
        toUserId: peerId,
        signal: { type: "ice", candidate: event.candidate.toJSON() }
      });
    }
  };
  connection.ontrack = (event) => {
    const stream = event.streams[0];
    if (stream === undefined) {
      return;
    }
    const audio = new Audio();
    audio.srcObject = stream;
    audio.autoplay = true;
    void audio.play().catch(() => undefined);
  };
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === "failed" || connection.connectionState === "closed") {
      connections.delete(peerId);
    }
  };
  set({});
  return connection;
};

const makeOffer = async (peerId: string, set: (partial: Partial<VoiceChannelState>) => void): Promise<void> => {
  if (currentConversationId === null) {
    return;
  }
  const connection = ensureConnection(peerId, set);
  if (connection.signalingState !== "stable") {
    return;
  }
  const offer = await connection.createOffer();
  await connection.setLocalDescription(offer);
  sendVoiceSignal({
    conversationId: currentConversationId,
    toUserId: peerId,
    signal: { type: "offer", sdp: offer.sdp ?? "" }
  });
};

export const useVoiceChannelStore = create<VoiceChannelState>()((set, get) => ({
  conversationId: null,
  joined: false,
  joining: false,
  muted: false,
  participants: [],
  localStream: null,
  error: null,

  join: async (conversationId, currentUser) => {
    if (get().joined && get().conversationId === conversationId) {
      return;
    }
    if (get().joined) {
      get().leave();
    }
    set({ joining: true, error: null });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStream = stream;
      rtcConfig = await rtcConfiguration();
      currentConversationId = conversationId;
      set({
        conversationId,
        joined: true,
        joining: false,
        localStream: stream,
        muted: false,
        participants: [currentUser]
      });
      sendVoiceJoin({ conversationId });
    } catch {
      set({ joining: false, error: "Нет доступа к микрофону" });
    }
  },

  rejoin: () => {
    if (currentConversationId !== null && get().joined) {
      sendVoiceJoin({ conversationId: currentConversationId });
    }
  },

  leave: () => {
    if (currentConversationId !== null) {
      sendVoiceLeave({ conversationId: currentConversationId });
    }
    currentConversationId = null;
    closeConnections();
    if (localStream !== null) {
      for (const track of localStream.getTracks()) {
        track.stop();
      }
    }
    localStream = null;
    set({ conversationId: null, joined: false, joining: false, muted: false, participants: [], localStream: null, error: null });
  },

  toggleMute: () => {
    if (localStream === null) {
      return;
    }
    const next = !get().muted;
    for (const track of localStream.getAudioTracks()) {
      track.enabled = !next;
    }
    set({ muted: next });
  },

  handlePeers: (payload) => {
    if (payload.conversationId !== currentConversationId) {
      return;
    }
    set((state) => {
      const merged = new Map(state.participants.map((user) => [user.id, user]));
      for (const peer of payload.peers) {
        merged.set(peer.id, peer);
      }
      return { participants: [...merged.values()] };
    });
    for (const peer of payload.peers) {
      void makeOffer(peer.id, set);
    }
  },

  handleJoined: (payload) => {
    if (payload.conversationId !== currentConversationId) {
      return;
    }
    set((state) =>
      state.participants.some((user) => user.id === payload.user.id)
        ? state
        : { participants: [...state.participants, payload.user] }
    );
  },

  handleLeft: (payload) => {
    if (payload.conversationId !== currentConversationId) {
      return;
    }
    const connection = connections.get(payload.user.id);
    if (connection !== undefined) {
      connection.close();
      connections.delete(payload.user.id);
    }
    set((state) => ({ participants: state.participants.filter((user) => user.id !== payload.user.id) }));
  },

  handleSignal: (payload) => {
    if (payload.conversationId !== currentConversationId || payload.fromUserId === undefined) {
      return;
    }
    const peerId = payload.fromUserId;
    void (async () => {
      const connection = ensureConnection(peerId, set);
      if (payload.signal.type === "offer") {
        await connection.setRemoteDescription({ type: "offer", sdp: payload.signal.sdp });
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        sendVoiceSignal({
          conversationId: payload.conversationId,
          toUserId: peerId,
          signal: { type: "answer", sdp: answer.sdp ?? "" }
        });
      } else if (payload.signal.type === "answer") {
        if (connection.signalingState === "have-local-offer") {
          await connection.setRemoteDescription({ type: "answer", sdp: payload.signal.sdp });
        }
      } else {
        const candidate = payload.signal.candidate as RTCIceCandidateInit;
        if (connection.remoteDescription === null) {
          const queued = pendingIce.get(peerId) ?? [];
          queued.push(candidate);
          pendingIce.set(peerId, queued);
          return;
        }
        await connection.addIceCandidate(candidate).catch(() => undefined);
      }
      const queued = pendingIce.get(peerId);
      if (queued !== undefined && connection.remoteDescription !== null) {
        pendingIce.delete(peerId);
        for (const candidate of queued) {
          await connection.addIceCandidate(candidate).catch(() => undefined);
        }
      }
    })();
  }
}));