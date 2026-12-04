import { NEWS_CHANNEL_NAME } from "@koda/shared/chats";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { conversationMembers, conversations, messages, users, type User } from "../db/schema.js";
import { env } from "../env.js";
import { hashPassword } from "../lib/password.js";
import { loggableError } from "../lib/errors.js";
import type { FastifyBaseLogger } from "fastify";

const generatePublicId = (): string => {
  const alphabet = "0123456789ABCDEF";
  let value = "";
  for (let index = 0; index < 9; index += 1) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `#${value}`;
};

const uniquePublicId = async (): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = generatePublicId();
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.publicId, candidate)).limit(1);
    if (rows.length === 0) {
      return candidate;
    }
  }
  throw new Error("could not allocate public id");
};

export const ensureAdminAccount = async (): Promise<User | null> => {
  if (env.admin.email === null || env.admin.password === null) {
    return null;
  }
  const existing = await db.select().from(users).where(eq(users.email, env.admin.email)).limit(1);
  const found = existing[0];
  if (found !== undefined) {
    if (!found.isAdmin) {
      const updated = await db.update(users).set({ isAdmin: true }).where(eq(users.id, found.id)).returning();
      return updated[0] ?? found;
    }
    return found;
  }
  const passwordHash = await hashPassword(env.admin.password);
  const inserted = await db
    .insert(users)
    .values({
      publicId: await uniquePublicId(),
      email: env.admin.email,
      passwordHash,
      displayName: env.admin.name,
      emailVerifiedAt: new Date(),
      isAdmin: true
    })
    .returning();
  return inserted[0] ?? null;
};

export const ensureNewsChannel = async (author: User | null): Promise<void> => {
  const existing = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.kind, "channel"), eq(conversations.name, NEWS_CHANNEL_NAME), isNull(conversations.spaceId)))
    .limit(1);
  let channel = existing[0];
  if (channel === undefined) {
    const owner =
      author ??
      (await db.select().from(users).where(and(isNull(users.deletedAt), eq(users.isAdmin, true))).limit(1))[0] ??
      (await db.select().from(users).where(isNull(users.deletedAt)).limit(1))[0];
    if (owner === undefined) {
      return;
    }
    const inserted = await db
      .insert(conversations)
      .values({
        kind: "channel",
        name: NEWS_CHANNEL_NAME,
        topic: "Новости и обновления Koda",
        createdBy: owner.id
      })
      .returning();
    channel = inserted[0];
    if (channel === undefined) {
      return;
    }
    await db
      .insert(messages)
      .values({
        conversationId: channel.id,
        authorId: owner.id,
        body: "Добро пожаловать в Koda News! Здесь мы публикуем обновления, анонсы и важные новости."
      })
      .onConflictDoNothing();
  }
  if (author !== null) {
    await db
      .insert(conversationMembers)
      .values({ conversationId: channel.id, userId: author.id })
      .onConflictDoNothing();
  }
};

export const runBootstrap = async (log: FastifyBaseLogger): Promise<void> => {
  try {
    const admin = await ensureAdminAccount();
    await ensureNewsChannel(admin);
  } catch (error) {
    log.warn({ err: loggableError(error) }, "bootstrap seed failed");
  }
};
