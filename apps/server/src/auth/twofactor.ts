import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { users, type User } from "../db/schema.js";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { generateTotpSecret, totpOtpauthUrl, verifyTotpCode } from "../lib/totp.js";

const ticketTtlSeconds = 5 * 60;

const ticketKey = new TextEncoder().encode(`2fa:${env.accessTokenSecret}`);

const signTicket = (userId: string, expiresAt: number): string =>
  createHmac("sha256", ticketKey).update(`${userId}:${expiresAt}`).digest("base64url");

export const createTwoFactorTicket = (userId: string): string => {
  const expiresAt = Math.floor(Date.now() / 1000) + ticketTtlSeconds;
  return `${userId}.${expiresAt}.${signTicket(userId, expiresAt)}`;
};

export const readTwoFactorTicket = (ticket: string): string => {
  const [userId, rawExpiresAt, signature] = ticket.split(".");
  const expiresAt = Number(rawExpiresAt);
  if (userId === undefined || signature === undefined || !Number.isFinite(expiresAt)) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  if (expiresAt * 1000 < Date.now()) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  const expected = Buffer.from(signTicket(userId, expiresAt));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  return userId;
};

export type TwoFactorSetup = {
  secret: string;
  otpauthUrl: string;
};

export const startTwoFactorSetup = async (userId: string): Promise<TwoFactorSetup> => {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = rows[0];
  if (user === undefined) {
    throw new AppError("UNAUTHORIZED");
  }
  if (user.totpEnabledAt !== null) {
    throw new AppError("TWO_FACTOR_ALREADY_ENABLED");
  }
  const secret = generateTotpSecret();
  await db.update(users).set({ totpSecret: secret, totpEnabledAt: null }).where(eq(users.id, userId));
  return { secret, otpauthUrl: totpOtpauthUrl(secret, user.email) };
};

const loadUser = async (userId: string): Promise<User> => {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = rows[0];
  if (user === undefined) {
    throw new AppError("UNAUTHORIZED");
  }
  return user;
};

export const enableTwoFactor = async (userId: string, code: string): Promise<void> => {
  const user = await loadUser(userId);
  if (user.totpSecret === null) {
    throw new AppError("TWO_FACTOR_SETUP_REQUIRED");
  }
  if (!verifyTotpCode(user.totpSecret, code)) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  await db.update(users).set({ totpEnabledAt: new Date() }).where(eq(users.id, userId));
};

export const disableTwoFactor = async (userId: string, code: string): Promise<void> => {
  const user = await loadUser(userId);
  if (user.totpSecret === null || user.totpEnabledAt === null) {
    throw new AppError("TWO_FACTOR_NOT_ENABLED");
  }
  if (!verifyTotpCode(user.totpSecret, code)) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  await db.update(users).set({ totpSecret: null, totpEnabledAt: null }).where(eq(users.id, userId));
};

export const verifyTwoFactorLogin = async (ticket: string, code: string): Promise<User> => {
  const user = await loadUser(readTwoFactorTicket(ticket));
  if (user.totpSecret === null || user.totpEnabledAt === null || user.deletedAt !== null) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  if (!verifyTotpCode(user.totpSecret, code)) {
    throw new AppError("TWO_FACTOR_INVALID");
  }
  return user;
};

export const isTwoFactorEnabled = async (userId: string): Promise<boolean> => {
  const user = await loadUser(userId);
  return user.totpEnabledAt !== null;
};
