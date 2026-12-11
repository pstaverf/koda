import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ready: true,
  failing: false,
  counts: new Map<string, number>()
}));

vi.mock("../src/redis/client.js", () => ({
  redis: {
    get status() {
      return state.ready ? "ready" : "connecting";
    }
  },
  pingRedis: vi.fn(),
  closeRedis: vi.fn()
}));

vi.mock("../src/lib/rateLimit.js", () => ({
  consumeLimit: vi.fn(async (key: string, limit: number) => {
    if (state.failing) {
      throw new Error("redis down");
    }
    const count = (state.counts.get(key) ?? 0) + 1;
    state.counts.set(key, count);
    return count <= limit;
  }),
  limitTtl: vi.fn()
}));

const { HTTP_REQUESTS_PER_WINDOW, createBurstGuard, registerShield } = await import(
  "../src/lib/shield.js"
);

const buildTestApp = async () => {
  const app = Fastify();
  registerShield(app);
  app.get("/healthz", async () => ({ status: "ok" }));
  app.get("/api/v1/probe", async () => ({ ok: true }));
  await app.ready();
  return app;
};

const hit = async (app: ReturnType<typeof Fastify>, url: string) =>
  app.inject({ method: "GET", url });

describe("http shield", () => {
  beforeEach(() => {
    state.ready = true;
    state.failing = false;
    state.counts.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows requests below the limit and answers 429 above it", async () => {
    const app = await buildTestApp();
    let lastStatus = 0;
    for (let index = 0; index < HTTP_REQUESTS_PER_WINDOW + 1; index += 1) {
      const response = await hit(app, "/api/v1/probe");
      lastStatus = response.statusCode;
    }
    expect(lastStatus).toBe(429);
    const blocked = await hit(app, "/api/v1/probe");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["retry-after"]).toBe("10");
    expect(blocked.json()).toMatchObject({ code: "RATE_LIMITED" });
    await app.close();
  });

  it("does not limit health checks", async () => {
    const app = await buildTestApp();
    let lastStatus = 0;
    for (let index = 0; index < HTTP_REQUESTS_PER_WINDOW + 50; index += 1) {
      const response = await hit(app, "/healthz");
      lastStatus = response.statusCode;
    }
    expect(lastStatus).toBe(200);
    await app.close();
  });

  it("fails open when redis is not ready", async () => {
    state.ready = false;
    const app = await buildTestApp();
    let lastStatus = 0;
    for (let index = 0; index < HTTP_REQUESTS_PER_WINDOW + 50; index += 1) {
      const response = await hit(app, "/api/v1/probe");
      lastStatus = response.statusCode;
    }
    expect(lastStatus).toBe(200);
    await app.close();
  });

  it("fails open when the limit store throws", async () => {
    state.failing = true;
    const app = await buildTestApp();
    const response = await hit(app, "/api/v1/probe");
    expect(response.statusCode).toBe(200);
    await app.close();
  });
});

describe("burst guard", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows a burst and blocks the excess", () => {
    const guard = createBurstGuard(3, 1_000);
    expect([guard(), guard(), guard(), guard()]).toEqual([true, true, true, false]);
  });

  it("resets after the window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const guard = createBurstGuard(1, 1_000);
    expect(guard()).toBe(true);
    expect(guard()).toBe(false);
    vi.setSystemTime(2_100);
    expect(guard()).toBe(true);
  });
});
