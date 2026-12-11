import { EMOJI_SET_SIZE, fingerprintEmojis, sha256Hex } from "@koda/shared/emojiFingerprint";

export type E2eeKeyPair = { privateKey: CryptoKey; publicKey: CryptoKey; publicKeyRaw: Uint8Array };

export const generateE2eeKeyPair = async (): Promise<E2eeKeyPair> => {
  const pair = (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const publicKeyRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, publicKeyRaw };
};

export const commitmentFor = async (publicKeyRaw: Uint8Array): Promise<string> =>
  sha256Hex(publicKeyRaw);

export const deriveSessionKey = async (privateKey: CryptoKey, peerPublicKeyRaw: Uint8Array): Promise<Uint8Array> => {
  const peerKey = await crypto.subtle.importKey("raw", peerPublicKeyRaw as unknown as BufferSource, { name: "X25519" }, false, []);
  const sharedBits = await crypto.subtle.deriveBits({ name: "X25519", public: peerKey }, privateKey, 256);
  const shared = new Uint8Array(sharedBits);
  const hkdfKey = await crypto.subtle.importKey("raw", shared as unknown as BufferSource, "HKDF", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("koda-call") },
    hkdfKey,
    256
  );
  return new Uint8Array(derived);
};

export const computeEmojis = async (sessionKey: Uint8Array, pubA: Uint8Array, pubB: Uint8Array): Promise<string[]> =>
  fingerprintEmojis(sessionKey, pubA, pubB);

export { EMOJI_SET_SIZE };