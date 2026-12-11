import type { FastifyInstance } from "fastify";
import { env } from "../env.js";
import { authGuard } from "../lib/guards.js";

export const registerCallRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get("/calls/ice", { preHandler: authGuard }, async (_request, reply) => {
    await reply.send({ data: { iceServers: env.calls.iceServers } });
  });
};
