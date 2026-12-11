import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { redis } from "../redis/client.js";
import { AppError, errorBody, loggableError } from "./errors.js";
import { consumeLimit } from "./rateLimit.js";

export const HTTP_WINDOW_SECONDS = 10;
export const HTTP_REQUESTS_PER_WINDOW = 600;
export const WS_CONNECT_LIMIT = 30;
export const WS_CONNECT_WINDOW_SECONDS = 60;
export const WS_MESSAGE_LIMIT = 120;
export const WS_MESSAGE_WINDOW_MS = 10_000;
export const WS_MAX_PENDING_MESSAGES = 64;
export const WS_MAX_CONNECTIONS_PER_USER = 8;

const exemptPaths = new Set(["/healthz", "/readyz"]);

const isExempt = (method: string, url: string): boolean => {
  if (method === "OPTIONS") {
    return true;
  }
  const path = url.split("?")[0] ?? "";
  return exemptPaths.has(path);
};

const rateLimited = async (reply: FastifyReply, retryAfter: number): Promise<FastifyReply> => {
  reply.header("Retry-After", String(retryAfter));
  return reply.status(429).send(errorBody(new AppError("RATE_LIMITED")));
};

export const registerShield = (app: FastifyInstance): void => {
  app.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    if (isExempt(request.method, request.url) || redis.status !== "ready") {
      return;
    }
    let allowed = true;
    try {
      allowed = await consumeLimit(
        `rl:http:${request.ip}`,
        HTTP_REQUESTS_PER_WINDOW,
        HTTP_WINDOW_SECONDS
      );
    } catch (error) {
      request.log.warn({ err: loggableError(error) }, "http rate limit check failed");
      return;
    }
    if (!allowed) {
      return rateLimited(reply, HTTP_WINDOW_SECONDS);
    }
  });
};

export const assertWsConnectAllowed = async (request: FastifyRequest): Promise<void> => {
  if (redis.status !== "ready") {
    return;
  }
  try {
    const allowed = await consumeLimit(
      `rl:ws_connect:${request.ip}`,
      WS_CONNECT_LIMIT,
      WS_CONNECT_WINDOW_SECONDS
    );
    if (!allowed) {
      throw new AppError("RATE_LIMITED");
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    request.log.warn({ err: loggableError(error) }, "websocket rate limit check failed");
  }
};

export const createBurstGuard = (limit: number, windowMs: number): (() => boolean) => {
  let windowStart = 0;
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= windowMs) {
      windowStart = now;
      count = 0;
    }
    count += 1;
    return count <= limit;
  };
};
