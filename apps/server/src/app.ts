import { API_PREFIX, BANNER_MAX_BYTES, CLIENT_HEADER, TIMEZONE_HEADER } from "@koda/shared/constants";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAccountRoutes } from "./account/routes.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { registerBlockRoutes } from "./blocks/routes.js";
import { registerCallRoutes } from "./calls/routes.js";
import { registerChatRoutes } from "./chats/routes.js";
import { pingDatabase } from "./db/client.js";
import { registerFriendRoutes } from "./friends/routes.js";
import { registerMediaRoutes } from "./media/routes.js";
import { registerPrivacyRoutes } from "./privacy/routes.js";
import { registerProfileRoutes } from "./profile/routes.js";
import { registerPushRoutes } from "./push/routes.js";
import { env } from "./env.js";
import { loggableError, registerErrorHandler } from "./lib/errors.js";
import { registerShield } from "./lib/shield.js";
import { pingRedis } from "./redis/client.js";
import { registerSessionRoutes } from "./sessions/routes.js";
import { registerWsRoutes } from "./ws/routes.js";

const jsonBodyLimitBytes = 102400;
const wsMaxPayloadBytes = 65536;

export const buildApp = (): FastifyInstance => {
  const app = Fastify({
    trustProxy: env.trustProxy,
    bodyLimit: jsonBodyLimitBytes,
    connectionTimeout: 30_000,
    requestTimeout: 120_000,
    keepAliveTimeout: 72_000,
    logger: {
      level: env.logLevel,
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"]
    }
  });

  app.register(helmet, { contentSecurityPolicy: false });
  app.register(cors, {
    origin: env.allowedOrigins,
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", CLIENT_HEADER, TIMEZONE_HEADER],
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]
  });
  app.register(cookie);
  app.register(multipart, { limits: { fileSize: BANNER_MAX_BYTES, files: 1 } });
  app.register(websocket, { options: { maxPayload: wsMaxPayloadBytes } });

  registerErrorHandler(app);
  registerShield(app);

  app.get("/healthz", async () => ({ status: "ok" }));

  app.get("/readyz", async (request, reply) => {
    try {
      await pingDatabase();
      await pingRedis();
      return { status: "ready" };
    } catch (error) {
      request.log.error({ err: loggableError(error) }, "readiness check failed");
      return reply.status(503).send({ status: "unavailable" });
    }
  });

  app.register(registerAuthRoutes, { prefix: API_PREFIX });
  app.register(registerProfileRoutes, { prefix: API_PREFIX });
  app.register(registerMediaRoutes, { prefix: API_PREFIX });
  app.register(registerFriendRoutes, { prefix: API_PREFIX });
  app.register(registerBlockRoutes, { prefix: API_PREFIX });
  app.register(registerPrivacyRoutes, { prefix: API_PREFIX });
  app.register(registerSessionRoutes, { prefix: API_PREFIX });
  app.register(registerAccountRoutes, { prefix: API_PREFIX });
  app.register(registerChatRoutes, { prefix: API_PREFIX });
  app.register(registerCallRoutes, { prefix: API_PREFIX });
  app.register(registerPushRoutes, { prefix: API_PREFIX });
  app.register(registerWsRoutes, { prefix: API_PREFIX });

  return app;
};
