import type { OAuthProviders } from "@koda/shared/auth";
import { and, eq } from "drizzle-orm";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { db } from "../db/client.js";
import { oauthAccounts, users, type User } from "../db/schema.js";
import { env } from "../env.js";
import { setRefreshCookie } from "../lib/cookies.js";
import { AppError } from "../lib/errors.js";
import { randomToken } from "../lib/hash.js";
import { hashPassword } from "../lib/password.js";
import { redis } from "../redis/client.js";
import { createAccount } from "./register.js";
import { createSession } from "./session.js";

type OAuthProvider = "google" | "telegram";

type OAuthState = {
  provider: OAuthProvider;
  redirect: string;
};

type OAuthIdentity = {
  provider: OAuthProvider;
  providerUserId: string;
  email: string | null;
  displayName: string | null;
};

const stateTtlSeconds = 600;
const telegramMaxAgeSeconds = 24 * 60 * 60;
const googleAuthorizeUrl = "https://accounts.google.com/o/oauth2/v2/auth";
const googleTokenUrl = "https://oauth2.googleapis.com/token";
const googleUserInfoUrl = "https://openidconnect.googleapis.com/v1/userinfo";

const stateKey = (state: string): string => `oauth:state:${state}`;

const queryValue = (request: FastifyRequest, name: string): string | null => {
  const query = request.query as Record<string, unknown>;
  const value = query[name];
  return typeof value === "string" && value.length > 0 ? value : null;
};

const safeRedirect = (value: string | null): string => {
  if (value === null || !value.startsWith("/") || value.startsWith("//")) {
    return "/chats";
  }
  return value;
};

const createState = async (provider: OAuthProvider, redirect: string): Promise<string> => {
  const state = randomToken(32);
  const record: OAuthState = { provider, redirect: safeRedirect(redirect) };
  await redis.set(stateKey(state), JSON.stringify(record), "EX", stateTtlSeconds);
  return state;
};

const consumeState = async (state: string | null, provider: OAuthProvider): Promise<OAuthState> => {
  if (state === null) {
    throw new AppError("OAUTH_STATE_INVALID");
  }
  const raw = await redis.get(stateKey(state));
  if (raw === null) {
    throw new AppError("OAUTH_STATE_INVALID");
  }
  await redis.del(stateKey(state));
  const record = JSON.parse(raw) as OAuthState;
  if (record.provider !== provider) {
    throw new AppError("OAUTH_STATE_INVALID");
  }
  return record;
};

export const oauthProviders = async (): Promise<OAuthProviders> => {
  const telegramEnabled = env.telegram.botToken !== null && env.telegram.botUsername !== null;
  const telegramState = telegramEnabled ? await createState("telegram", "/chats") : null;
  return {
    google: env.google.clientId !== null && env.google.clientSecret !== null,
    telegram: {
      enabled: telegramEnabled,
      botUsername: env.telegram.botUsername,
      state: telegramState
    }
  };
};

const googleRedirectUri = (): string => `${env.publicApiUrl}/api/v1/auth/oauth/google/callback`;

export const startGoogle = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const clientId = env.google.clientId;
  if (clientId === null || env.google.clientSecret === null) {
    throw new AppError("OAUTH_UNAVAILABLE");
  }
  const state = await createState("google", safeRedirect(queryValue(request, "redirect")));
  const url = new URL(googleAuthorizeUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", googleRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  await reply.code(302).header("location", url.toString()).send();
};

const redirectToApp = (reply: FastifyReply, next: string): void => {
  const url = new URL(`${env.appUrl}/auth/callback`);
  url.searchParams.set("next", next);
  void reply.code(302).header("location", url.toString()).send();
};

const redirectWithError = (reply: FastifyReply, code: string): void => {
  const url = new URL(`${env.appUrl}/auth/callback`);
  url.searchParams.set("error", code);
  void reply.code(302).header("location", url.toString()).send();
};

const readRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const readString = (record: Record<string, unknown>, key: string): string | null => {
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : null;
};

const findLinkedUser = async (identity: OAuthIdentity): Promise<User | null> => {
  const rows = await db
    .select({ user: users })
    .from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId))
    .where(and(eq(oauthAccounts.provider, identity.provider), eq(oauthAccounts.providerUserId, identity.providerUserId)))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  if (row.user.deletedAt !== null) {
    throw new AppError("OAUTH_FAILED");
  }
  return row.user;
};

const findUserByEmail = async (email: string): Promise<User | null> => {
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  if (row.deletedAt !== null) {
    throw new AppError("OAUTH_FAILED");
  }
  return row;
};

const linkAccount = async (identity: OAuthIdentity, userId: string): Promise<void> => {
  try {
    await db.insert(oauthAccounts).values({
      provider: identity.provider,
      providerUserId: identity.providerUserId,
      userId,
      email: identity.email
    });
  } catch (error) {
    const failure = error as { code?: string };
    if (failure.code !== "23505") {
      throw error;
    }
  }
};

const sanitizeDisplayName = (value: string | null): string | null => {
  if (value === null) {
    return null;
  }
  const trimmed = value.replace(/\s+/g, " ").trim().slice(0, 32);
  return trimmed.length > 0 ? trimmed : null;
};

const placeholderEmail = (provider: OAuthProvider, providerUserId: string): string => {
  const local = `${provider}_${providerUserId}`.toLowerCase().replace(/[^a-z0-9._-]/g, "");
  return `${local.slice(0, 200)}@${provider}.local`;
};

const resolveOAuthUser = async (identity: OAuthIdentity): Promise<User> => {
  const linked = await findLinkedUser(identity);
  if (linked !== null) {
    return linked;
  }
  if (identity.email !== null) {
    const existing = await findUserByEmail(identity.email);
    if (existing !== null) {
      await linkAccount(identity, existing.id);
      return existing;
    }
  }
  const email = identity.email ?? placeholderEmail(identity.provider, identity.providerUserId);
  const passwordHash = await hashPassword(randomToken(32));
  const created = await createAccount(email, passwordHash, sanitizeDisplayName(identity.displayName));
  await linkAccount(identity, created.id);
  return created;
};

const completeLogin = async (request: FastifyRequest, reply: FastifyReply, identity: OAuthIdentity, next: string): Promise<void> => {
  const user = await resolveOAuthUser(identity);
  const session = await createSession({
    userId: user.id,
    userAgent: request.headers["user-agent"] ?? null,
    ip: request.ip
  });
  setRefreshCookie(reply, session.refreshToken, session.maxAgeSeconds);
  redirectToApp(reply, next);
};

const exchangeGoogleCode = async (code: string): Promise<OAuthIdentity> => {
  const clientId = env.google.clientId;
  const clientSecret = env.google.clientSecret;
  if (clientId === null || clientSecret === null) {
    throw new AppError("OAUTH_UNAVAILABLE");
  }
  const tokenResponse = await fetch(googleTokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code"
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!tokenResponse.ok) {
    throw new AppError("OAUTH_FAILED");
  }
  const token = readRecord(await tokenResponse.json());
  const accessToken = readString(token, "access_token");
  if (accessToken === null) {
    throw new AppError("OAUTH_FAILED");
  }
  const userInfoResponse = await fetch(googleUserInfoUrl, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000)
  });
  if (!userInfoResponse.ok) {
    throw new AppError("OAUTH_FAILED");
  }
  const profile = readRecord(await userInfoResponse.json());
  const subject = readString(profile, "sub");
  if (subject === null) {
    throw new AppError("OAUTH_FAILED");
  }
  const email = readString(profile, "email")?.trim().toLowerCase() ?? null;
  const emailVerified = profile["email_verified"] === true;
  return {
    provider: "google",
    providerUserId: subject,
    email: email !== null && emailVerified ? email : null,
    displayName: readString(profile, "name")
  };
};

export const googleCallback = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  if (env.google.clientId === null || env.google.clientSecret === null) {
    redirectWithError(reply, "OAUTH_UNAVAILABLE");
    return;
  }
  let next = "/chats";
  try {
    const state = await consumeState(queryValue(request, "state"), "google");
    next = state.redirect;
    if (queryValue(request, "error") !== null) {
      redirectWithError(reply, "OAUTH_FAILED");
      return;
    }
    const code = queryValue(request, "code");
    if (code === null) {
      redirectWithError(reply, "OAUTH_FAILED");
      return;
    }
    const identity = await exchangeGoogleCode(code);
    await completeLogin(request, reply, identity, next);
  } catch (error) {
    request.log.warn({ err: error }, "google oauth failed");
    redirectWithError(reply, "OAUTH_FAILED");
  }
};

const verifyTelegramAuth = (request: FastifyRequest): OAuthIdentity => {
  const botToken = env.telegram.botToken;
  if (botToken === null) {
    throw new AppError("OAUTH_UNAVAILABLE");
  }
  const query = request.query as Record<string, unknown>;
  const receivedHash = queryValue(request, "hash");
  const id = queryValue(request, "id");
  const authDate = Number(queryValue(request, "auth_date"));
  if (receivedHash === null || id === null || !Number.isFinite(authDate)) {
    throw new AppError("OAUTH_FAILED");
  }
  if (Math.abs(Date.now() / 1000 - authDate) > telegramMaxAgeSeconds) {
    throw new AppError("OAUTH_FAILED");
  }
  const pairs: string[] = [];
  for (const key of Object.keys(query).sort()) {
    if (key === "hash" || key === "state") {
      continue;
    }
    const value = query[key];
    if (typeof value === "string") {
      pairs.push(`${key}=${value}`);
    }
  }
  const secret = createHash("sha256").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(pairs.join("\n")).digest("hex").toLowerCase();
  const provided = receivedHash.toLowerCase();
  if (provided.length !== expected.length || !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    throw new AppError("OAUTH_FAILED");
  }
  const firstName = queryValue(request, "first_name") ?? "";
  const lastName = queryValue(request, "last_name") ?? "";
  const displayName = `${firstName} ${lastName}`.trim() || queryValue(request, "username");
  return {
    provider: "telegram",
    providerUserId: id,
    email: null,
    displayName
  };
};

export const telegramCallback = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  if (env.telegram.botToken === null) {
    redirectWithError(reply, "OAUTH_UNAVAILABLE");
    return;
  }
  try {
    const state = await consumeState(queryValue(request, "state"), "telegram");
    const identity = verifyTelegramAuth(request);
    await completeLogin(request, reply, identity, state.redirect);
  } catch (error) {
    request.log.warn({ err: error }, "telegram oauth failed");
    redirectWithError(reply, "OAUTH_FAILED");
  }
};
