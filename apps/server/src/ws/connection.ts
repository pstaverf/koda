import { WS_AUTH_TIMEOUT_MS } from "@koda/shared/constants";
import { wsEnvelopeSchema, type WsServerEvent } from "@koda/shared/ws";
import type { WebSocket } from "@fastify/websocket";
import type { FastifyBaseLogger } from "fastify";
import { isSessionRevoked } from "../auth/session.js";
import { loggableError } from "../lib/errors.js";
import {
  WS_MAX_CONNECTIONS_PER_USER,
  WS_MAX_PENDING_MESSAGES,
  WS_MESSAGE_LIMIT,
  WS_MESSAGE_WINDOW_MS,
  createBurstGuard
} from "../lib/shield.js";
import { authenticateMessage } from "./auth.js";
import { countUserClients, registerClient, unregisterClient, type WsClient } from "./hub.js";
import { handlePresenceSubscribe, markConnected, markDisconnected, markHeartbeat } from "./presence.js";
import { handleChatTyping } from "./typing.js";
import { handleCallSignal } from "./calls.js";
import { handleVoiceJoin, handleVoiceLeave, handleVoiceSignal, leaveAllVoiceRooms } from "./voice.js";

const policyViolation = 1008;
const unsupportedData = 1003;
const internalError = 1011;
const tryAgainLater = 1013;

export type WsConnection = {
  onPong: () => void;
  onTick: () => void;
};

type RawMessage = Buffer | ArrayBuffer | Buffer[];

const messageText = (data: RawMessage): string => {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data).toString("utf8");
  }
  return data.toString("utf8");
};

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

export const createConnection = (socket: WebSocket, log: FastifyBaseLogger): WsConnection => {
  let client: WsClient | null = null;
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  const messageGuard = createBurstGuard(WS_MESSAGE_LIMIT, WS_MESSAGE_WINDOW_MS);

  const close = (code: number, reason: string): void => {
    if (socket.readyState === socket.OPEN || socket.readyState === socket.CONNECTING) {
      socket.close(code, reason);
    }
  };

  const send = (event: WsServerEvent): void => {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(event));
    }
  };

  const authTimer = setTimeout(() => {
    if (client === null) {
      close(policyViolation, "auth timeout");
    }
  }, WS_AUTH_TIMEOUT_MS);

  const authenticate = async (raw: string): Promise<void> => {
    const identity = await authenticateMessage(raw);
    if (closed) {
      return;
    }
    if (identity === null) {
      close(policyViolation, "unauthorized");
      return;
    }
    clearTimeout(authTimer);
    if (countUserClients(identity.userId) >= WS_MAX_CONNECTIONS_PER_USER) {
      close(tryAgainLater, "too many connections");
      return;
    }
    const created: WsClient = { ...identity, subscriptions: new Set(), send, close };
    try {
      await markConnected(created.userId);
    } catch (error) {
      log.warn({ err: loggableError(error) }, "websocket presence registration failed");
      close(internalError, "presence unavailable");
      return;
    }
    if (closed) {
      await markDisconnected(created.userId);
      return;
    }
    client = created;
    registerClient(created);
    send({ type: "auth:ok", payload: { userId: created.userId } });
  };

  const route = async (current: WsClient, raw: string): Promise<void> => {
    const envelope = wsEnvelopeSchema.safeParse(parseJson(raw));
    if (!envelope.success) {
      close(unsupportedData, "invalid message");
      return;
    }
    if (envelope.data.type === "presence:subscribe") {
      if (!(await handlePresenceSubscribe(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
    if (envelope.data.type === "chat:typing") {
      if (!(await handleChatTyping(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
    if (envelope.data.type === "call:signal") {
      if (!(await handleCallSignal(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
    if (envelope.data.type === "voice:join") {
      if (!(await handleVoiceJoin(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
    if (envelope.data.type === "voice:leave") {
      if (!(await handleVoiceLeave(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
    if (envelope.data.type === "voice:signal") {
      if (!(await handleVoiceSignal(current, envelope.data.payload))) {
        close(unsupportedData, "invalid message");
      }
      return;
    }
  };

  const handle = async (raw: string): Promise<void> => {
    if (closed) {
      return;
    }
    if (client === null) {
      await authenticate(raw);
      return;
    }
    await route(client, raw);
  };

  const enqueue = (task: () => Promise<void>): void => {
    queue = queue.then(task).catch((error: unknown) => {
      log.warn({ err: loggableError(error) }, "websocket message failed");
    });
  };

  socket.on("message", (data: RawMessage, isBinary: boolean) => {
    if (isBinary) {
      close(unsupportedData, "binary not supported");
      return;
    }
    if (!messageGuard()) {
      close(policyViolation, "message rate limit");
      return;
    }
    if (pending >= WS_MAX_PENDING_MESSAGES) {
      close(tryAgainLater, "too many pending messages");
      return;
    }
    const raw = messageText(data);
    pending += 1;
    enqueue(async () => {
      try {
        await handle(raw);
      } finally {
        pending -= 1;
      }
    });
  });

  socket.on("error", () => {
    close(policyViolation, "socket error");
  });

  socket.on("close", () => {
    closed = true;
    clearTimeout(authTimer);
    enqueue(async () => {
      const current = client;
      client = null;
      if (current === null) {
        return;
      }
      unregisterClient(current);
      leaveAllVoiceRooms(current.userId);
      await markDisconnected(current.userId);
    });
  });

  return {
    onPong: () => {
      const current = client;
      if (current !== null) {
        markHeartbeat(current.userId).catch(() => undefined);
      }
    },
    onTick: () => {
      const current = client;
      if (current === null) {
        return;
      }
      isSessionRevoked(current.sessionId)
        .then((revoked) => {
          if (revoked) {
            close(policyViolation, "session revoked");
          }
        })
        .catch(() => undefined);
    }
  };
};
