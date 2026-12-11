import { pushSubscriptionInput, pushUnsubscribeInput } from "@koda/shared/push";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { validateInput } from "../lib/errors.js";
import { authGuard, requireUserId } from "../lib/guards.js";
import { pushConfig, removePushSubscription, savePushSubscription } from "./service.js";

const readConfig = async (_request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  await reply.send({ data: pushConfig() });
};

const subscribe = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const input = validateInput(pushSubscriptionInput, request.body);
  await savePushSubscription(userId, input);
  await reply.send({ data: null });
};

const unsubscribe = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const input = validateInput(pushUnsubscribeInput, request.body);
  await removePushSubscription(userId, input.endpoint);
  await reply.send({ data: null });
};

export const registerPushRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get("/push/config", { preHandler: authGuard }, readConfig);
  app.post("/push/subscribe", { preHandler: authGuard }, subscribe);
  app.post("/push/unsubscribe", { preHandler: authGuard }, unsubscribe);
};
