import { API_PREFIX } from "@koda/shared/constants";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";

const urlTtlSeconds = 6 * 60 * 60;

const signingKey = new TextEncoder().encode(`media:${env.accessTokenSecret}`);

const signatureFor = (key: string, expiresAt: number): string =>
  createHmac("sha256", signingKey).update(`${key}:${expiresAt}`).digest("base64url");

export const mediaUrl = (key: string | null): string | null => {
  if (key === null) {
    return null;
  }
  const expiresAt = Math.floor(Date.now() / 1000) + urlTtlSeconds;
  const signature = signatureFor(key, expiresAt);
  return `${API_PREFIX}/media/file?k=${encodeURIComponent(key)}&e=${expiresAt}&s=${signature}`;
};

export const mediaUrlOrNull = (key: string | null): string | null => mediaUrl(key);

export const isMediaKeyAllowed = (key: string): boolean =>
  (key.startsWith("avatars/") || key.startsWith("banners/") || key.startsWith("audio/") || key.startsWith("chat/")) && !key.includes("..");

export const verifyMediaSignature = (key: string, expiresAt: number, signature: string): boolean => {
  if (!Number.isFinite(expiresAt) || expiresAt * 1000 < Date.now() || !isMediaKeyAllowed(key)) {
    return false;
  }
  const expected = Buffer.from(signatureFor(key, expiresAt));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
