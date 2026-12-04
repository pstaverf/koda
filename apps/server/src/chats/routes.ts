import {
  chatMessagesQuerySchema,
  chatSearchQuerySchema,
  conversationParamsSchema,
  createChannelInput,
  createDmInput,
  createSpaceInput,
  joinSpaceInput,
  sendMessageInput,
  chatReactionInputSchema,
  spaceParamsSchema
} from "@koda/shared/chats";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { validateInput } from "../lib/errors.js";
import { authGuard, requireUserId } from "../lib/guards.js";
import {
  createChannel,
  createSpace,
  joinSpace,
  listChats,
  markConversationRead,
  newsChannelView,
  openDm,
  readMessages,
  searchChats,
  sendMessage,
  subscribeNewsChannel,
  toggleMessageReaction
} from "./service.js";

const readOverview = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const overview = await listChats(requireUserId(request));
  await reply.send({ data: overview });
};

const createSpaceRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const input = validateInput(createSpaceInput, request.body);
  const space = await createSpace(userId, input.name);
  await reply.send({ data: space });
};

const createChannelRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const params = validateInput(spaceParamsSchema, request.params);
  const input = validateInput(createChannelInput, request.body);
  const channel = await createChannel(userId, params.spaceId, input.name);
  await reply.send({ data: channel });
};

const joinSpaceRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const input = validateInput(joinSpaceInput, request.body);
  await joinSpace(userId, input.inviteCode);
  await reply.send({ data: null });
};

const openDmRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const input = validateInput(createDmInput, request.body);
  const conversation = await openDm(userId, input.publicId);
  await reply.send({ data: conversation });
};

const readMessagesRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const params = validateInput(conversationParamsSchema, request.params);
  const query = validateInput(chatMessagesQuerySchema, request.query);
  const page = await readMessages(userId, params.conversationId, query.limit);
  await reply.send({ data: page });
};

const sendMessageRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const params = validateInput(conversationParamsSchema, request.params);
  const input = validateInput(sendMessageInput, request.body);
  const message = await sendMessage(userId, params.conversationId, input);
  await reply.send({ data: message });
};

const reactRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const params = request.params as { conversationId?: unknown; messageId?: unknown };
  const conversationId = typeof params.conversationId === "string" ? params.conversationId : "";
  const messageId = typeof params.messageId === "string" ? params.messageId : "";
  const body = request.body as { emoji?: unknown };
  const input = validateInput(chatReactionInputSchema, { emoji: body.emoji });
  const result = await toggleMessageReaction(userId, conversationId, messageId, input.emoji);
  await reply.send({ data: result });
};

const readRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const params = validateInput(conversationParamsSchema, request.params);
  await markConversationRead(userId, params.conversationId);
  await reply.send({ data: null });
};

const searchRoute = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const userId = requireUserId(request);
  const query = validateInput(chatSearchQuerySchema, request.query);
  const hits = await searchChats(userId, query.q);
  await reply.send({ data: { hits } });
};

const readNews = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  await reply.send({ data: await newsChannelView(requireUserId(request)) });
};

const subscribeNews = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  await reply.send({ data: await subscribeNewsChannel(requireUserId(request)) });
};

export const registerChatRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get("/chats", { preHandler: authGuard }, readOverview);
  app.get("/chats/news", { preHandler: authGuard }, readNews);
  app.post("/chats/news/subscribe", { preHandler: authGuard }, subscribeNews);
  app.post("/chats/spaces", { preHandler: authGuard }, createSpaceRoute);
  app.post("/chats/spaces/join", { preHandler: authGuard }, joinSpaceRoute);
  app.post("/chats/spaces/:spaceId/channels", { preHandler: authGuard }, createChannelRoute);
  app.post("/chats/dms", { preHandler: authGuard }, openDmRoute);
  app.get("/chats/conversations/:conversationId/messages", { preHandler: authGuard }, readMessagesRoute);
  app.post("/chats/conversations/:conversationId/messages", { preHandler: authGuard }, sendMessageRoute);
  app.post("/chats/conversations/:conversationId/messages/:messageId/reactions", { preHandler: authGuard }, reactRoute);
  app.post("/chats/conversations/:conversationId/read", { preHandler: authGuard }, readRoute);
  app.get("/chats/search", { preHandler: authGuard }, searchRoute);
};
