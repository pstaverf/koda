import {
  chatMessagesQuerySchema,
  chatSearchQuerySchema,
  conversationParamsSchema,
  conversationMessageParamsSchema,
  createChannelInput,
  createDmInput,
  createSpaceInput,
  joinSpaceInput,
  sendMessageInput,
  chatReactionInputSchema,
  spaceParamsSchema,
  setMemberRoleInput,
  kickMemberInput,
  transferOwnershipInput,
  createInviteInput,
  pinMessageInput,
  editMessageInput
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
  toggleMessageReaction,
  pinMessage,
  readPinnedMessages,
  transferSpaceOwnership,
  deleteSpace,
  createSpaceInvite,
  joinBySpaceInvite,
  listSpaceMembers,
  setSpaceMemberRole,
  kickSpaceMember,
  listSpaceInvites,
  revokeSpaceInvite,
  editMessage,
  readMessageHistory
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
  const channel = await createChannel(userId, params.spaceId, input.name, input.kind ?? "text");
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
  const params = validateInput(conversationMessageParamsSchema, request.params);
  const body = request.body as { emoji?: unknown };
  const input = validateInput(chatReactionInputSchema, { emoji: body.emoji });
  const result = await toggleMessageReaction(userId, params.conversationId, params.messageId, input.emoji);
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
  app.get("/chats/conversations/:conversationId/pinned", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(conversationParamsSchema, request.params);
    await reply.send({ data: await readPinnedMessages(userId, params.conversationId) });
  });
  app.get("/chats/search", { preHandler: authGuard }, searchRoute);
  app.patch("/chats/conversations/:conversationId/messages/:messageId", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(conversationMessageParamsSchema, request.params);
    const input = validateInput(editMessageInput, request.body);
    const message = await editMessage(userId, params.conversationId, params.messageId, input.body);
    await reply.send({ data: message });
  });
  app.get("/chats/conversations/:conversationId/messages/:messageId/history", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(conversationMessageParamsSchema, request.params);
    await reply.send({ data: await readMessageHistory(userId, params.conversationId, params.messageId) });
  });
  app.post("/chats/conversations/:conversationId/messages/:messageId/pin", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(conversationMessageParamsSchema, request.params);
    const input = validateInput(pinMessageInput, request.body);
    await pinMessage(userId, params.conversationId, params.messageId, input.pinned);
    await reply.send({ data: null });
  });
  app.get("/chats/spaces/:spaceId/members", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    await reply.send({ data: await listSpaceMembers(userId, params.spaceId) });
  });
  app.post("/chats/spaces/:spaceId/members/role", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    const input = validateInput(setMemberRoleInput, request.body);
    await setSpaceMemberRole(userId, params.spaceId, input.userId, input.role);
    await reply.send({ data: null });
  });
  app.post("/chats/spaces/:spaceId/members/kick", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    const input = validateInput(kickMemberInput, request.body);
    await kickSpaceMember(userId, params.spaceId, input.userId);
    await reply.send({ data: null });
  });
  app.post("/chats/spaces/:spaceId/transfer", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    const input = validateInput(transferOwnershipInput, request.body);
    await transferSpaceOwnership(userId, params.spaceId, input.newOwnerId);
    await reply.send({ data: null });
  });
  app.delete("/chats/spaces/:spaceId", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    await deleteSpace(userId, params.spaceId);
    await reply.send({ data: null });
  });
  app.get("/chats/spaces/:spaceId/invites", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    await reply.send({ data: await listSpaceInvites(userId, params.spaceId) });
  });
  app.post("/chats/spaces/:spaceId/invites", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    const input = validateInput(createInviteInput, request.body);
    const result = await createSpaceInvite(userId, params.spaceId, input.maxUses ?? null, input.expiresAt ?? null);
    await reply.send({ data: result });
  });
  app.delete("/chats/spaces/:spaceId/invites/:code", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const params = validateInput(spaceParamsSchema, request.params);
    const inviteParams = request.params as { code?: unknown };
    const code = typeof inviteParams.code === "string" ? inviteParams.code : "";
    await revokeSpaceInvite(userId, params.spaceId, code);
    await reply.send({ data: null });
  });
  app.post("/chats/invites/join", { preHandler: authGuard }, async (request, reply) => {
    const userId = requireUserId(request);
    const body = request.body as { code?: unknown };
    const result = await joinBySpaceInvite(userId, String(body.code ?? ""));
    await reply.send({ data: result });
  });
};
