import type { ChatMessage } from "@koda/shared/chats";
import { pushSubscriptionInput, pushUnsubscribeInput } from "@koda/shared/push";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  insertValues: vi.fn(),
  onConflictDoUpdate: vi.fn(),
  delete: vi.fn(),
  deleteWhere: vi.fn(),
  select: vi.fn(),
  selectFrom: vi.fn(),
  selectWhere: vi.fn(),
  update: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  exists: vi.fn(),
  sendPush: vi.fn(),
  pushEnabled: vi.fn(),
  pushPublicKey: vi.fn()
}));

vi.mock("../src/db/client.js", () => ({
  db: {
    insert: mocks.insert,
    delete: mocks.delete,
    select: mocks.select,
    update: mocks.update
  }
}));

vi.mock("../src/redis/client.js", () => ({
  redis: { exists: mocks.exists }
}));

vi.mock("../src/profile/service.js", () => ({
  presenceKey: (userId: string): string => `presence:${userId}`
}));

vi.mock("../src/push/webpush.js", () => ({
  pushEnabled: mocks.pushEnabled,
  pushPublicKey: mocks.pushPublicKey,
  sendPush: mocks.sendPush
}));

const { pushConfig, notifyNewMessage, removePushSubscription, savePushSubscription } = await import(
  "../src/push/service.js"
);

const endpoint = "https://push.example.com/send/abc";
const subscriptionRow = {
  id: "sub-1",
  userId: "user-1",
  endpoint,
  p256dh: "p256dh-key",
  auth: "auth-key",
  lastUsedAt: null,
  createdAt: new Date()
};

const message: ChatMessage = {
  id: "message-1",
  conversationId: "conv-1",
  author: {
    id: "author-1",
    publicId: "#AUTHOR",
    displayName: "Аня",
    avatarUrl: null,
    isAdmin: false,
    bio: null,
    bannerUrl: null,
    bannerStyle: null
  },
  kind: "voice",
  body: "",
  audioUrl: "https://cdn.example.com/audio.webm",
  audioDurationMs: 1200,
  audioWaveform: null,
  replyToMessageId: null,
  pinnedAt: null,
  mediaUrl: null,
  mediaKind: null,
  stickerId: null,
  reactions: [],
  editedAt: null,
  createdAt: new Date().toISOString()
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.insert.mockReturnValue({ values: mocks.insertValues });
  mocks.insertValues.mockReturnValue({ onConflictDoUpdate: mocks.onConflictDoUpdate });
  mocks.onConflictDoUpdate.mockResolvedValue(undefined);
  mocks.delete.mockReturnValue({ where: mocks.deleteWhere });
  mocks.deleteWhere.mockResolvedValue(undefined);
  mocks.select.mockReturnValue({ from: mocks.selectFrom });
  mocks.selectFrom.mockReturnValue({ where: mocks.selectWhere });
  mocks.selectWhere.mockResolvedValue([]);
  mocks.update.mockReturnValue({ set: mocks.updateSet });
  mocks.updateSet.mockReturnValue({ where: mocks.updateWhere });
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.exists.mockResolvedValue(0);
  mocks.pushEnabled.mockReturnValue(true);
  mocks.pushPublicKey.mockReturnValue("public-key");
});

describe("push subscription input", () => {
  it("accepts a browser subscription", () => {
    const input = { endpoint, p256dh: "BPublicKey", auth: "BAuthSecret" };
    expect(pushSubscriptionInput.parse(input)).toEqual(input);
  });

  it("rejects insecure endpoints and incomplete keys", () => {
    expect(pushSubscriptionInput.safeParse({ endpoint: "http://push.example.com/x", p256dh: "a", auth: "b" }).success).toBe(false);
    expect(pushSubscriptionInput.safeParse({ endpoint, p256dh: "", auth: "b" }).success).toBe(false);
    expect(pushSubscriptionInput.safeParse({ endpoint, p256dh: "a", auth: "" }).success).toBe(false);
    expect(pushSubscriptionInput.safeParse({ endpoint, p256dh: "a".repeat(257), auth: "b" }).success).toBe(false);
    expect(
      pushSubscriptionInput.safeParse({ endpoint: `https://push.example.com/${"a".repeat(2048)}`, p256dh: "a", auth: "b" })
        .success
    ).toBe(false);
  });

  it("accepts an endpoint for unsubscribe", () => {
    expect(pushUnsubscribeInput.parse({ endpoint })).toEqual({ endpoint });
    expect(pushUnsubscribeInput.safeParse({ endpoint: "not-a-url" }).success).toBe(false);
  });
});

describe("push config", () => {
  it("reports the server keys", () => {
    expect(pushConfig()).toEqual({ enabled: true, publicKey: "public-key" });
  });

  it("reports notifications as disabled without vapid keys", () => {
    mocks.pushEnabled.mockReturnValue(false);
    mocks.pushPublicKey.mockReturnValue(null);
    expect(pushConfig()).toEqual({ enabled: false, publicKey: null });
  });
});

describe("push subscriptions", () => {
  it("stores the subscription of the current user and refreshes it on conflict", async () => {
    const input = { endpoint, p256dh: "p256dh-key", auth: "auth-key" };
    await savePushSubscription("user-1", input);

    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.insertValues).toHaveBeenCalledWith({
      userId: "user-1",
      endpoint,
      p256dh: "p256dh-key",
      auth: "auth-key"
    });
    expect(mocks.onConflictDoUpdate).toHaveBeenCalledTimes(1);
    const options = mocks.onConflictDoUpdate.mock.calls[0]?.[0] as {
      target: unknown;
      set: { userId: string; p256dh: string; auth: string; lastUsedAt: Date };
    };
    expect(options.target).toBeDefined();
    expect(options.set.userId).toBe("user-1");
    expect(options.set.p256dh).toBe("p256dh-key");
    expect(options.set.auth).toBe("auth-key");
    expect(options.set.lastUsedAt).toBeInstanceOf(Date);
  });

  it("deletes only the endpoint of the current user", async () => {
    await removePushSubscription("user-1", endpoint);
    expect(mocks.delete).toHaveBeenCalledTimes(1);
    expect(mocks.deleteWhere).toHaveBeenCalledTimes(1);
    expect(mocks.deleteWhere.mock.calls[0]?.[0]).toBeDefined();
  });
});

describe("push notifications", () => {
  it("does nothing when vapid keys are not configured", async () => {
    mocks.pushEnabled.mockReturnValue(false);
    await notifyNewMessage(message, "author-1", ["user-1", "user-2"]);
    expect(mocks.exists).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.sendPush).not.toHaveBeenCalled();
  });

  it("skips the author and recipients with an active session", async () => {
    mocks.exists.mockImplementation(async (key: string) => (key === "presence:user-2" ? 1 : 0));
    mocks.selectWhere.mockResolvedValue([subscriptionRow]);
    mocks.sendPush.mockResolvedValue("ok");

    await notifyNewMessage(message, "author-1", ["author-1", "user-2", "user-3"]);

    expect(mocks.exists).toHaveBeenCalledWith("presence:user-2");
    expect(mocks.exists).toHaveBeenCalledWith("presence:user-3");
    expect(mocks.sendPush).toHaveBeenCalledTimes(1);
    expect(mocks.sendPush).toHaveBeenCalledWith(subscriptionRow, {
      title: "Аня",
      body: "Голосовое сообщение",
      url: expect.stringContaining("/chats?c=conv-1"),
      tag: "conv-conv-1"
    });
  });

  it("removes subscriptions that the push service reports as gone", async () => {
    mocks.selectWhere.mockResolvedValue([subscriptionRow]);
    mocks.sendPush.mockResolvedValue("gone");

    await notifyNewMessage(message, "author-1", ["user-1"]);

    expect(mocks.delete).toHaveBeenCalledTimes(1);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("marks delivered subscriptions as used", async () => {
    mocks.selectWhere.mockResolvedValue([subscriptionRow]);
    mocks.sendPush.mockResolvedValue("ok");

    await notifyNewMessage(message, "author-1", ["user-1"]);

    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.updateSet).toHaveBeenCalledWith({ lastUsedAt: expect.any(Date) as Date });
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("keeps subscriptions when delivery fails and sends text previews", async () => {
    const textMessage: ChatMessage = { ...message, kind: "text", body: "x".repeat(200) };
    mocks.selectWhere.mockResolvedValue([subscriptionRow]);
    mocks.sendPush.mockResolvedValue("failed");

    await notifyNewMessage(textMessage, "author-1", ["user-1"]);

    const payload = mocks.sendPush.mock.calls[0]?.[1] as { body: string };
    expect(payload.body).toBe("x".repeat(140));
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
