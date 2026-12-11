import { fetchCallIceConfig } from "../api/calls.js";

const fallbackIceServers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
let cached: Promise<RTCIceServer[]> | null = null;

const loadIceServers = (): Promise<RTCIceServer[]> => {
  cached ??= fetchCallIceConfig()
    .then((config) => config.iceServers)
    .catch(() => fallbackIceServers);
  return cached;
};

export const rtcConfiguration = async (): Promise<RTCConfiguration> => ({
  iceServers: await loadIceServers()
});
