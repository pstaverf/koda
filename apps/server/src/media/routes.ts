import {
  AVATAR_MAX_BYTES,
  BANNER_MAX_BYTES
} from "@koda/shared/constants";
import type { ChatMediaUploadResult, VoiceUploadResult } from "@koda/shared/chats";
import { CHAT_VOICE_MAX_BYTES } from "@koda/shared/chats";
import { type AvatarResult, type BannerResult, type MediaKind, mediaMaxBytes } from "@koda/shared/profile";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { users, type User } from "../db/schema.js";
import { AppError } from "../lib/errors.js";
import { authGuard, requireUserId } from "../lib/guards.js";
import { removeStoredObject, requireActiveUser } from "../profile/service.js";
import { randomHex } from "../lib/hash.js";
import { mediaObjectKey, processImage, processedImageType } from "./images.js";
import { getObject, putObject } from "./storage.js";
import { mediaUrl, verifyMediaSignature } from "./urls.js";

const multipartOverheadBytes = 64 * 1024;

const readUpload = async (request: FastifyRequest, kind: MediaKind): Promise<Buffer> => {
  if (!request.isMultipart()) {
    throw new AppError("MEDIA_TYPE_UNSUPPORTED");
  }
  const file = await request.file({ limits: { fileSize: mediaMaxBytes[kind], files: 1, fields: 0 } });
  if (file === undefined) {
    throw new AppError("FIELD_REQUIRED");
  }
  const buffer = await file.toBuffer();
  if (file.file.truncated || buffer.length > mediaMaxBytes[kind]) {
    throw new AppError("MEDIA_TOO_LARGE");
  }
  if (buffer.length === 0) {
    throw new AppError("FIELD_REQUIRED");
  }
  return buffer;
};

type AudioFormat = { extension: string; contentType: string };

const audioFormats: { format: AudioFormat; matches: (buffer: Buffer) => boolean }[] = [
  {
    format: { extension: "webm", contentType: "audio/webm" },
    matches: (buffer) => buffer.length > 4 && buffer.readUInt32BE(0) === 0x1a45dfa3
  },
  {
    format: { extension: "ogg", contentType: "audio/ogg" },
    matches: (buffer) => buffer.length > 4 && buffer.subarray(0, 4).toString("ascii") === "OggS"
  },
  {
    format: { extension: "m4a", contentType: "audio/mp4" },
    matches: (buffer) => buffer.length > 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp"
  },
  {
    format: { extension: "mp3", contentType: "audio/mpeg" },
    matches: (buffer) =>
      buffer.length > 3 &&
      ((buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) ||
        (buffer[0] === 0xff && (buffer[1] === 0xfb || buffer[1] === 0xf3 || buffer[1] === 0xf2)))
  },
  {
    format: { extension: "wav", contentType: "audio/wav" },
    matches: (buffer) => buffer.length > 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF"
  }
];

const detectAudioFormat = (buffer: Buffer): AudioFormat | null =>
  audioFormats.find((entry) => entry.matches(buffer))?.format ?? null;

const readAudioUpload = async (request: FastifyRequest): Promise<Buffer> => {
  if (!request.isMultipart()) {
    throw new AppError("MEDIA_TYPE_UNSUPPORTED");
  }
  const file = await request.file({ limits: { fileSize: CHAT_VOICE_MAX_BYTES, files: 1, fields: 0 } });
  if (file === undefined) {
    throw new AppError("FIELD_REQUIRED");
  }
  const buffer = await file.toBuffer();
  if (file.file.truncated || buffer.length > CHAT_VOICE_MAX_BYTES) {
    throw new AppError("MEDIA_TOO_LARGE");
  }
  if (buffer.length === 0) {
    throw new AppError("FIELD_REQUIRED");
  }
  return buffer;
};

const uploadVoice = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const buffer = await readAudioUpload(request);
  const audio = detectAudioFormat(buffer);
  if (audio === null) {
    throw new AppError("MEDIA_TYPE_UNSUPPORTED");
  }
  const key = `audio/${userId}/${randomHex(16)}.${audio.extension}`;
  await putObject(key, buffer, audio.contentType);
  const result: VoiceUploadResult = { audioKey: key, audioUrl: `${mediaUrl(key) ?? ""}` };
  await reply.send({ data: result });
};

const uploadChatMedia = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  if (!request.isMultipart()) {
    throw new AppError("MEDIA_TYPE_UNSUPPORTED");
  }
  const file = await request.file({ limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 } });
  if (file === undefined) {
    throw new AppError("FIELD_REQUIRED");
  }
  const buffer = await file.toBuffer();
  if (file.file.truncated || buffer.length > 10 * 1024 * 1024) {
    throw new AppError("MEDIA_TOO_LARGE");
  }
  if (buffer.length === 0) {
    throw new AppError("FIELD_REQUIRED");
  }
  const mimeType = file.mimetype || "application/octet-stream";
  if (!mimeType.startsWith("image/") && !mimeType.startsWith("video/")) {
    throw new AppError("MEDIA_TYPE_UNSUPPORTED");
  }
  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1]?.split(";")[0] ?? "bin";
  const key = `chat/${userId}/${randomHex(16)}.${extension}`;
  await putObject(key, buffer, mimeType);
  const result: ChatMediaUploadResult = { mediaKey: key, mediaUrl: mediaUrl(key) ?? "" };
  await reply.send({ data: result });
};

const saveUser = async (userId: string, changes: Partial<Pick<User, "avatarKey" | "bannerKey" | "bannerStyle">>): Promise<User> => {
  const updated = await db.update(users).set(changes).where(eq(users.id, userId)).returning();
  const row = updated[0];
  if (row === undefined) {
    throw new AppError("UNAUTHORIZED");
  }
  return row;
};

const avatarResult = (user: User): AvatarResult => ({
  avatarUrl: mediaUrl(user.avatarKey)
});

const bannerResult = (user: User): BannerResult => ({
  bannerUrl: mediaUrl(user.bannerKey),
  bannerStyle: user.bannerStyle ?? null
});

const serveMedia = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const query = request.query as { k?: unknown; e?: unknown; s?: unknown };
  const key = typeof query.k === "string" ? query.k : null;
  const expiresAt = typeof query.e === "string" ? Number(query.e) : Number.NaN;
  const signature = typeof query.s === "string" ? query.s : null;
  if (key === null || signature === null || !verifyMediaSignature(key, expiresAt, signature)) {
    await reply.status(404).send({ code: "NOT_FOUND", message: "not found" });
    return;
  }
  try {
    const object = await getObject(key);
    await reply
      .header("Content-Type", object.contentType)
      .header("Cache-Control", "private, max-age=86400")
      .header("X-Content-Type-Options", "nosniff")
      .send(object.body);
  } catch {
    await reply.status(404).send({ code: "NOT_FOUND", message: "not found" });
  }
};

const uploadAvatar = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const current = await requireActiveUser(userId);
  const image = await processImage(await readUpload(request, "avatar"), "avatar");
  const key = mediaObjectKey("avatar", userId);
  await putObject(key, image, processedImageType);
  const user = await saveUser(userId, { avatarKey: key });
  await removeStoredObject(current.avatarKey);
  await reply.send({ data: avatarResult(user) });
};

const deleteAvatar = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const current = await requireActiveUser(userId);
  const user = await saveUser(userId, { avatarKey: null });
  await removeStoredObject(current.avatarKey);
  await reply.send({ data: avatarResult(user) });
};

const uploadBanner = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const current = await requireActiveUser(userId);
  const image = await processImage(await readUpload(request, "banner"), "banner");
  const key = mediaObjectKey("banner", userId);
  await putObject(key, image, processedImageType);
  const user = await saveUser(userId, { bannerKey: key, bannerStyle: { type: "image" } });
  await removeStoredObject(current.bannerKey);
  await reply.send({ data: bannerResult(user) });
};

const deleteBanner = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const current = await requireActiveUser(userId);
  const user = await saveUser(userId, { bannerKey: null, bannerStyle: null });
  await removeStoredObject(current.bannerKey);
  await reply.send({ data: bannerResult(user) });
};

export const registerMediaRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get("/media/file", serveMedia);
  app.post(
    "/media/avatar",
    { preHandler: authGuard, bodyLimit: AVATAR_MAX_BYTES + multipartOverheadBytes },
    uploadAvatar
  );
  app.delete("/media/avatar", { preHandler: authGuard }, deleteAvatar);
  app.post(
    "/media/banner",
    { preHandler: authGuard, bodyLimit: BANNER_MAX_BYTES + multipartOverheadBytes },
    uploadBanner
  );
  app.delete("/media/banner", { preHandler: authGuard }, deleteBanner);
  app.post(
    "/media/voice",
    { preHandler: authGuard, bodyLimit: CHAT_VOICE_MAX_BYTES + multipartOverheadBytes },
    uploadVoice
  );
  app.post(
    "/media/chat",
    { preHandler: authGuard, bodyLimit: 10 * 1024 * 1024 + multipartOverheadBytes },
    uploadChatMedia
  );
};
