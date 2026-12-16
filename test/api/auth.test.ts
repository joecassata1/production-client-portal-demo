import { describe, expect, it } from "vitest";
import { LIMITS } from "@/lib/api/route";
import { prisma } from "@/lib/db";
import { DEMO_ACCOUNTS, DEMO_MARKER_ID, DEMO_TTL_MS } from "@/lib/demo";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createToken, hashToken, revokeToken, verifyToken } from "@/lib/services/tokens";
import { makeProject, seedWorld, setupTestDb } from "../db";
import { api } from "./client";

setupTestDb();

describe("bearer tokens", () => {
  it("a token acts as its owner, with the owner's permissions", async () => {
    const { couple, project, otherProject } = await seedWorld();
    const { token } = await createToken(couple.actor, { name: "script" });
    const me = await api("GET", "/api/v1/me", { token });
    expect(me.body.data).toMatchObject({ id: couple.user.id, role: "COUPLE", viaToken: true });
    expect((await api("GET", `/api/v1/projects/${project.id}`, { token })).status).toBe(200);
    expect((await api("GET", `/api/v1/projects/${otherProject.id}`, { token })).status).toBe(403);
  });

  it("stores only a hash, never the token", async () => {
    const { couple } = await seedWorld();
    const { token, record } = await createToken(couple.actor, { name: "script" });
    const row = await prisma.apiToken.findUniqueOrThrow({ where: { id: record.id } });
    expect(row.tokenHash).toBe(await hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token.slice(4));
    expect(record.prefix).toBe(token.slice(0, 8));
  });

  it("a revoked token stops working at once", async () => {
    const { couple } = await seedWorld();
    const { token, record } = await createToken(couple.actor, { name: "script" });
    await revokeToken(couple.actor, record.id);
    const r = await api("GET", "/api/v1/me", { token });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthorized");
  });

  it("an expired token stops working", async () => {
    const { couple } = await seedWorld();
    const { token, record } = await createToken(couple.actor, { name: "script" });
    await prisma.apiToken.update({ where: { id: record.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await verifyToken(token)).toBeNull();
  });

  it("refuses unknown tokens and malformed headers", async () => {
    expect((await api("GET", "/api/v1/me", { token: "rsp_not-a-real-token" })).status).toBe(401);
    expect((await api("GET", "/api/v1/me", { headers: { authorization: "Basic abc" } })).status).toBe(401);
  });

  it("caps a demo account's token at the next demo reset", async () => {
    const markerCreated = new Date(Date.now() - 2 * 60 * 60 * 1000); // seeded 2 hours ago
    await prisma.project.create({ data: { id: DEMO_MARKER_ID, title: "Riley & Sam", createdAt: markerCreated } });
    const demo = await prisma.user.create({ data: { email: DEMO_ACCOUNTS.client, role: "COUPLE" } });
    const { record } = await createToken({ kind: "user", userId: demo.id, role: "COUPLE" }, { name: "demo", expiresInDays: 365 });
    expect(record.expiresAt.getTime()).toBe(markerCreated.getTime() + DEMO_TTL_MS);
  });

  it("the demo reset deletes demo accounts, and their tokens with them", async () => {
    const demo = await prisma.user.create({ data: { email: DEMO_ACCOUNTS.admin, role: "ADMIN" } });
    await createToken({ kind: "user", userId: demo.id, role: "ADMIN" }, { name: "demo" });
    await prisma.user.delete({ where: { id: demo.id } }); // what resetDemoData() does
    expect(await prisma.apiToken.count()).toBe(0);
  });
});

describe("cross-site protection for cookie sessions", () => {
  it("refuses a cookie-authenticated write from another origin", async () => {
    const { couple, project } = await seedWorld();
    const r = await api("POST", `/api/v1/projects/${project.id}/messages`, {
      as: couple.actor,
      body: { body: "hi" },
      headers: { origin: "https://evil.example" },
    });
    expect(r.status).toBe(403);
  });

  it("allows the same write from the portal's own origin, or with a token from anywhere", async () => {
    const { couple, project } = await seedWorld();
    const same = await api("POST", `/api/v1/projects/${project.id}/messages`, {
      as: couple.actor,
      body: { body: "hi" },
      headers: { origin: "http://localhost:8788" },
    });
    expect(same.status).toBe(201);
    const { token } = await createToken(couple.actor, { name: "script" });
    const viaToken = await api("POST", `/api/v1/projects/${project.id}/messages`, {
      token,
      body: { body: "hi" },
      headers: { origin: "https://elsewhere.example" },
    });
    expect(viaToken.status).toBe(201);
  });

  it("rejects bodies that aren't JSON", async () => {
    const { admin } = await seedWorld();
    const r = await api("POST", "/api/v1/projects", {
      as: admin.actor,
      body: "title=x",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(r.status).toBe(400);
    const broken = await api("POST", "/api/v1/projects", { as: admin.actor, body: "{not json" });
    expect(broken.status).toBe(400);
  });
});

describe("rate limiting (D1 counters)", () => {
  it("counts within a window and starts over in the next", async () => {
    const t = Date.UTC(2026, 8, 26, 12, 0, 0);
    expect((await consumeRateLimit("k", 2, 60, t)).ok).toBe(true);
    expect((await consumeRateLimit("k", 2, 60, t + 1000)).remaining).toBe(0);
    const third = await consumeRateLimit("k", 2, 60, t + 2000);
    expect(third).toMatchObject({ ok: false, retryAfterSec: 58 });
    expect((await consumeRateLimit("k", 2, 60, t + 61_000)).ok).toBe(true);
    expect(await prisma.rateLimit.count()).toBe(1); // one row per key, updated in place
  });

  it("stops writing once a key is over its limit, and stays refused", async () => {
    const t = Date.UTC(2026, 8, 26, 12, 0, 0);
    for (let i = 0; i < 3; i++) await consumeRateLimit("flood", 2, 60, t + i);
    for (let i = 0; i < 3; i++) expect((await consumeRateLimit("flood", 2, 60, t + 10 + i)).ok).toBe(false);
    expect((await prisma.rateLimit.findUnique({ where: { key: "flood" } }))?.count).toBe(3);
    expect((await consumeRateLimit("flood", 2, 60, t + 61_000)).ok).toBe(true);
  });

  it("the API answers 429 with Retry-After once an IP is over its limit", async () => {
    const { couple } = await seedWorld();
    const nowSec = Math.floor(Date.now() / 1000);
    await prisma.rateLimit.create({
      data: { key: "api:ip:203.0.113.7", windowStart: nowSec - (nowSec % LIMITS.windowSec), count: LIMITS.perIp },
    });
    const r = await api("GET", "/api/v1/me", { as: couple.actor });
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("rate_limited");
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    // A different IP is unaffected.
    const other = await api("GET", "/api/v1/me", { as: couple.actor, headers: { "cf-connecting-ip": "198.51.100.1" } });
    expect(other.status).toBe(200);
    expect(other.headers.get("x-ratelimit-remaining")).toBe(String(LIMITS.perIp - 1));
  });

  it("limits each token separately from the IP", async () => {
    const { couple } = await seedWorld();
    const { token, record } = await createToken(couple.actor, { name: "busy" });
    const nowSec = Math.floor(Date.now() / 1000);
    await prisma.rateLimit.create({
      data: { key: `api:token:${record.id}`, windowStart: nowSec - (nowSec % LIMITS.windowSec), count: LIMITS.perToken },
    });
    expect((await api("GET", "/api/v1/me", { token })).status).toBe(429);
    expect((await api("GET", "/api/v1/me", { as: couple.actor })).status).toBe(200);
  });
});

describe("archived projects through the API", () => {
  it("a couple loses API access when their wedding is archived", async () => {
    const { couple } = await seedWorld();
    const old = await makeProject("Old", [couple.user.id], { archivedAt: new Date() });
    expect((await api("GET", `/api/v1/projects/${old.id}/messages`, { as: couple.actor })).status).toBe(403);
  });
});
