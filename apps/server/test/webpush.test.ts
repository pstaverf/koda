import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes } from "node:crypto";
import { jwtVerify } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  encryptPayload,
  parseVapidKeys,
  sendPushWith,
  vapidAuthorization,
  type PushPayload,
  type Vapid
} from "../src/push/webpush.js";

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

type ClientKeys = {
  privateKey: Buffer;
  publicKey: Buffer;
  authSecret: Buffer;
  p256dh: string;
  auth: string;
};

const createClientKeys = (): ClientKeys => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const authSecret = randomBytes(16);
  return {
    privateKey: ecdh.getPrivateKey(),
    publicKey: ecdh.getPublicKey(),
    authSecret,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: authSecret.toString("base64url")
  };
};

const padPrivateKey = (value: Buffer): Buffer =>
  value.length === 32 ? value : Buffer.concat([Buffer.alloc(32 - value.length), value]);

const createVapid = (): { keys: Vapid; publicKey: Buffer } => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey();
  const keys = parseVapidKeys(publicKey.toString("base64url"), padPrivateKey(ecdh.getPrivateKey()).toString("base64url"));
  if (keys === null) {
    throw new Error("failed to build vapid keys");
  }
  return { keys, publicKey };
};

const decryptPushBody = (body: Buffer, client: ClientKeys, authSecret: Buffer): string => {
  const salt = body.subarray(0, 16);
  const recordSize = body.readUInt32BE(16);
  const keyIdLength = body.readUInt8(20);
  const serverPublic = body.subarray(21, 21 + keyIdLength);
  const ciphertext = body.subarray(21 + keyIdLength);
  expect(recordSize).toBe(4096);
  expect(keyIdLength).toBe(65);
  expect(serverPublic.length).toBe(65);
  expect(serverPublic[0]).toBe(4);

  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(client.privateKey);
  const sharedSecret = ecdh.computeSecret(serverPublic);
  const authInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), client.publicKey, serverPublic]);
  const ikm = hkdfExpand(hkdfExtract(authSecret, sharedSecret), authInfo, 32);
  const prk = hkdfExtract(salt, ikm);
  const contentKey = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12);

  const decipher = createDecipheriv("aes-128-gcm", contentKey, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plaintext = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final()
  ]);
  expect(plaintext[plaintext.length - 1]).toBe(2);
  return plaintext.subarray(0, plaintext.length - 1).toString("utf8");
};

const payload: PushPayload = {
  title: "Аня",
  body: "Привет",
  url: "https://trykoda.bond/chats?c=conv-1",
  tag: "conv-conv-1"
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("push payload encryption", () => {
  it("encrypts a payload that the subscription key can decrypt", () => {
    const client = createClientKeys();
    const body = encryptPayload(JSON.stringify(payload), client.p256dh, client.auth);
    expect(decryptPushBody(body, client, client.authSecret)).toBe(JSON.stringify(payload));
  });

  it("uses a fresh salt for every message", () => {
    const client = createClientKeys();
    const first = encryptPayload(JSON.stringify(payload), client.p256dh, client.auth);
    const second = encryptPayload(JSON.stringify(payload), client.p256dh, client.auth);
    expect(first.subarray(0, 16).equals(second.subarray(0, 16))).toBe(false);
    expect(first.equals(second)).toBe(false);
  });

  it("rejects malformed subscription keys", () => {
    const client = createClientKeys();
    expect(() => encryptPayload(JSON.stringify(payload), "short", client.auth)).toThrow("invalid push keys");
    expect(() => encryptPayload(JSON.stringify(payload), client.p256dh, "short")).toThrow("invalid push keys");
  });
});

describe("vapid authorization", () => {
  it("signs a verifiable JWT for the endpoint origin", async () => {
    const { keys, publicKey } = createVapid();
    const subject = "mailto:test@koda.local";
    const header = await vapidAuthorization(keys, "https://push.example.com/send/abc", subject);
    expect(header.endsWith(`,k=${keys.publicKey}`)).toBe(true);
    expect(header.startsWith("vapid t=")).toBe(true);

    const token = header.slice("vapid t=".length).split(",k=")[0];
    const verifyKey = createPublicKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        x: publicKey.subarray(1, 33).toString("base64url"),
        y: publicKey.subarray(33, 65).toString("base64url")
      }
    });
    const verified = await jwtVerify(token ?? "", verifyKey).catch(() => null);
    expect(verified).not.toBeNull();
    expect(verified?.protectedHeader.alg).toBe("ES256");
    expect(verified?.payload.aud).toBe("https://push.example.com");
    expect(verified?.payload.sub).toBe(subject);
  });

  it("reuses the cached token for the same audience", async () => {
    const { keys } = createVapid();
    const first = await vapidAuthorization(keys, "https://push.example.com/send/abc", "mailto:test@koda.local");
    const second = await vapidAuthorization(keys, "https://push.example.com/send/def", "mailto:test@koda.local");
    expect(second).toBe(first);
  });
});

describe("parse vapid keys", () => {
  it("returns null when keys are missing or do not match", () => {
    const { keys } = createVapid();
    expect(parseVapidKeys(null, null)).toBeNull();
    expect(parseVapidKeys(keys.publicKey, null)).toBeNull();
    expect(parseVapidKeys(keys.publicKey, "too-short")).toBeNull();

    const other = createECDH("prime256v1");
    other.generateKeys();
    expect(parseVapidKeys(keys.publicKey, other.getPrivateKey().toString("base64url"))).toBeNull();
  });
});

describe("send push", () => {
  it("posts an encrypted body with vapid authorization and TTL", async () => {
    const client = createClientKeys();
    const { keys } = createVapid();
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const subscription = {
      endpoint: "https://push.example.com/send/abc",
      p256dh: client.p256dh,
      auth: client.auth
    };
    const result = await sendPushWith(keys, subscription, payload);
    expect(result).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe(subscription.endpoint);
    const init = call?.[1];
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400"
    });
    expect(String((init?.headers as Record<string, string>).Authorization).startsWith("vapid t=")).toBe(true);
    expect(decryptPushBody(init?.body as Buffer, client, client.authSecret)).toBe(JSON.stringify(payload));
  });

  it("reports gone subscriptions for 404 and 410", async () => {
    const client = createClientKeys();
    const { keys } = createVapid();
    const subscription = {
      endpoint: "https://push.example.com/send/abc",
      p256dh: client.p256dh,
      auth: client.auth
    };

    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(null, { status: 404 })));
    expect(await sendPushWith(keys, subscription, payload)).toBe("gone");

    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(null, { status: 410 })));
    expect(await sendPushWith(keys, subscription, payload)).toBe("gone");
  });

  it("reports failed for server errors and network errors", async () => {
    const client = createClientKeys();
    const { keys } = createVapid();
    const subscription = {
      endpoint: "https://push.example.com/send/abc",
      p256dh: client.p256dh,
      auth: client.auth
    };

    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(null, { status: 500 })));
    expect(await sendPushWith(keys, subscription, payload)).toBe("failed");

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new Error("offline");
      })
    );
    expect(await sendPushWith(keys, subscription, payload)).toBe("failed");
  });
});
