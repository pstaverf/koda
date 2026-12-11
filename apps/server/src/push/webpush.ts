import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { env } from "../env.js";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
};

export type PushKeys = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type Vapid = {
  privateKey: ReturnType<typeof createPrivateKey>;
  publicKey: string;
};

const recordSize = 4096;
const publicKeyLength = 65;
const authSecretLength = 16;
const encoder = new TextEncoder();

const decodeKey = (value: string): Buffer => Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");

const encodeKey = (value: Buffer): string =>
  value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const hmac = (key: Uint8Array, value: Uint8Array): Buffer => createHmac("sha256", key).update(value).digest();

const hkdfExtract = (salt: Uint8Array, ikm: Uint8Array): Buffer => hmac(salt, ikm);

const hkdfExpand = (prk: Uint8Array, info: Uint8Array, length: number): Buffer => {
  let block: Buffer = Buffer.alloc(0);
  let output: Buffer = Buffer.alloc(0);
  for (let counter = 1; output.length < length; counter += 1) {
    block = hmac(prk, Buffer.concat([block, info, Buffer.from([counter])]));
    output = Buffer.concat([output, block]);
  }
  return output.subarray(0, length);
};

export const parseVapidKeys = (publicKey: string | null, privateKey: string | null): Vapid | null => {
  if (publicKey === null || privateKey === null) {
    return null;
  }
  const decoded = decodeKey(privateKey);
  if (decoded.length === 0 || decoded.length > 32) {
    return null;
  }
  const raw = decoded.length === 32 ? decoded : Buffer.concat([Buffer.alloc(32 - decoded.length), decoded]);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(raw);
  const publicBytes = ecdh.getPublicKey();
  const derivedPublicKey = encodeKey(publicBytes);
  if (derivedPublicKey !== publicKey) {
    return null;
  }
  const key = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: encodeKey(publicBytes.subarray(1, 33)),
      y: encodeKey(publicBytes.subarray(33, publicKeyLength)),
      d: encodeKey(raw)
    }
  });
  return { privateKey: key, publicKey };
};

const vapid = parseVapidKeys(env.push.publicKey, env.push.privateKey);

export const pushEnabled = (): boolean => vapid !== null;

export const pushPublicKey = (): string | null => vapid?.publicKey ?? null;

const jwtCache = new Map<string, { token: string; expiresAt: number }>();

export const vapidAuthorization = async (keys: Vapid, endpoint: string, subject: string): Promise<string> => {
  const audience = new URL(endpoint).origin;
  const cacheKey = `${keys.publicKey}:${audience}`;
  const cached = jwtCache.get(cacheKey);
  if (cached !== undefined && cached.expiresAt > Date.now()) {
    return `vapid t=${cached.token},k=${keys.publicKey}`;
  }
  const lifetimeSeconds = 12 * 60 * 60;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setAudience(audience)
    .setSubject(subject)
    .setExpirationTime(Math.floor(Date.now() / 1000) + lifetimeSeconds)
    .sign(keys.privateKey);
  jwtCache.set(cacheKey, { token, expiresAt: Date.now() + (lifetimeSeconds - 60) * 1000 });
  return `vapid t=${token},k=${keys.publicKey}`;
};

export const encryptPayload = (payload: string, p256dh: string, auth: string): Buffer => {
  const clientPublic = decodeKey(p256dh);
  const authSecret = decodeKey(auth);
  if (clientPublic.length !== publicKeyLength || authSecret.length !== authSecretLength) {
    throw new Error("invalid push keys");
  }
  const ephemeral = createECDH("prime256v1");
  ephemeral.generateKeys();
  const serverPublic = ephemeral.getPublicKey();
  const sharedSecret = ephemeral.computeSecret(clientPublic);

  const authInfo = Buffer.concat([
    encoder.encode("WebPush: info\0"),
    clientPublic,
    serverPublic
  ]);
  const ikm = hkdfExpand(hkdfExtract(authSecret, sharedSecret), authInfo, 32);
  const salt = randomBytes(16);
  const prk = hkdfExtract(salt, ikm);
  const contentKey = hkdfExpand(prk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfExpand(prk, encoder.encode("Content-Encoding: nonce\0"), 12);

  const plaintext = Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])]);
  const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const recordHeader = Buffer.alloc(5);
  recordHeader.writeUInt32BE(recordSize, 0);
  recordHeader.writeUInt8(publicKeyLength, 4);
  return Buffer.concat([salt, recordHeader, serverPublic, ciphertext]);
};

export const sendPushWith = async (
  keys: Vapid,
  subscription: PushKeys,
  payload: PushPayload
): Promise<"ok" | "gone" | "failed"> => {
  try {
    const authorization = await vapidAuthorization(keys, subscription.endpoint, env.push.subject);
    const body = encryptPayload(JSON.stringify(payload), subscription.p256dh, subscription.auth);
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal"
      },
      body,
      signal: AbortSignal.timeout(10000)
    });
    if (response.status === 404 || response.status === 410) {
      return "gone";
    }
    return response.ok ? "ok" : "failed";
  } catch {
    return "failed";
  }
};

export const sendPush = async (subscription: PushKeys, payload: PushPayload): Promise<"ok" | "gone" | "failed"> => {
  if (vapid === null) {
    return "failed";
  }
  return sendPushWith(vapid, subscription, payload);
};
