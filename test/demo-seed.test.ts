import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { prisma } from "@/lib/db";
import { DEMO_ACCOUNTS, DEMO_MARKER_ID, DEMO_TTL_MS } from "@/lib/demo";
import { ensureFreshDemoData, resetDemoData } from "@/lib/demo-seed";
import type { UserActor } from "@/lib/services/actor";
import { dashboardMembership, updateProject } from "@/lib/services/projects";
import { uploadFile } from "@/lib/services/files";
import { search } from "@/lib/services/search";
import { hashToken } from "@/lib/services/tokens";
import { makeUser, setupTestDb, stampEnvironment, testEnv } from "./db";

setupTestDb();
beforeEach(() => stampEnvironment("demo")); // the reset refuses any other database (test/demo-guard.test.ts)

async function demoActor(email: string): Promise<UserActor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { kind: "user", userId: u.id, role: u.role as UserActor["role"] };
}

describe("demo reset", () => {
  it("restores only the seeded wedding for its demo client on a demo database", async () => {
    await resetDemoData();
    const client = await demoActor(DEMO_ACCOUNTS.client);
    const admin = await demoActor(DEMO_ACCOUNTS.admin);
    const other = await prisma.project.findFirstOrThrow({ where: { id: { not: DEMO_MARKER_ID } } });
    await updateProject(admin, other.id, { archived: true });
    await updateProject(admin, DEMO_MARKER_ID, { archived: true });
    await stampEnvironment("production");
    expect(await dashboardMembership(client.userId)).toBeNull();
    await stampEnvironment("demo");
    expect(await dashboardMembership(admin.userId)).toBeNull();
    expect((await dashboardMembership(client.userId))?.project.id).toBe(DEMO_MARKER_ID);
    expect(await prisma.project.count({ where: { id: other.id, archivedAt: { not: null } } })).toBe(1);
  });

  it("clears the Stripe delivery log", async () => {
    await prisma.stripeWebhookLog.create({ data: { verified: false, result: "BAD_SIGNATURE" } });
    await resetDemoData();
    expect(await prisma.stripeWebhookLog.count()).toBe(0);
  });

  it("builds the fictional demo from an empty database", async () => {
    await resetDemoData();
    const projects = await prisma.project.findMany({ orderBy: { title: "asc" } });
    expect(projects.map((p) => p.title)).toEqual(["Jamie & Priya", "Morgan & Casey", "Riley & Sam"]);
    expect(projects.some((p) => p.id === DEMO_MARKER_ID)).toBe(true);
    const emails = (await prisma.user.findMany()).map((u) => u.email).sort();
    expect(emails).toEqual(Object.values(DEMO_ACCOUNTS).sort());
    const payments = await prisma.payment.findMany({ include: { invoice: { select: { status: true } } } });
    expect(payments.map((p) => p.outcome).sort()).toEqual(["APPLIED", "APPLIED", "NOT_PAYABLE"]);
    expect(payments.every((p) => p.invoice.status === "PAID" && p.stripeSessionId.startsWith("cs_test_demo_"))).toBe(true);

    // The bell has one unread for each demo account; the example webhook is off, with a history.
    for (const email of Object.values(DEMO_ACCOUNTS)) {
      const u = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(await prisma.notification.count({ where: { userId: u.id, readAt: null } }), email).toBe(1);
    }
    const [endpoint] = await prisma.webhookEndpoint.findMany({ include: { deliveries: { include: { attemptLog: true } } } });
    expect(endpoint).toMatchObject({ active: false, url: expect.stringMatching(/^https:\/\/hooks\.example\.com\//) });
    expect(endpoint.deliveries.map((d) => [d.status, d.attemptLog.length]).sort()).toEqual([["SUCCEEDED", 1], ["SUCCEEDED", 2]]);
    for (const d of endpoint.deliveries) expect(JSON.parse(d.payload)).toMatchObject({ id: d.eventId, type: d.eventType });
  });

  it("seeds data search can find, scoped to the client's own wedding", async () => {
    await resetDemoData();
    const client = await demoActor(DEMO_ACCOUNTS.client);
    const admin = await demoActor(DEMO_ACCOUNTS.admin);

    const photog = await search(client, { q: "photog" });
    expect(photog.length).toBeGreaterThan(0);
    for (const r of photog) expect(r.projectId).toBe(DEMO_MARKER_ID);
    expect(await search(client, { q: "golden hour" })).toEqual([]);
    expect((await search(admin, { q: "golden hour" })).map((r) => r.projectTitle)).toEqual(["Jamie & Priya"]);
    expect((await search(client, { q: "last dance" })).map((r) => r.kind)).toContain("event");
  });

  it("wipes what visitors changed and every identity they left, and keeps the admins in ADMIN_EMAILS", async () => {
    await resetDemoData();
    const client = await demoActor(DEMO_ACCOUNTS.client);
    const realAdmin = await makeUser("ADMIN", "Real");
    const savedAdmins = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = `someone-else@example.com, ${realAdmin.user.email}`;
    onTestFinished(() => {
      process.env.ADMIN_EMAILS = savedAdmins;
    });
    // A visitor from when the demo took Google sign-ins (review F8), and a couple a visitor invited.
    const visitor = await prisma.user.create({
      data: {
        email: "recruiter@gmail.example", name: "A Recruiter", image: "https://lh3.example/avatar",
        accounts: { create: { type: "oidc", provider: "google", providerAccountId: "1234567890" } },
        sessions: { create: { sessionToken: "visitor-session", expires: new Date(Date.now() + DEMO_TTL_MS) } },
      },
    });
    await makeUser("COUPLE", "Invited");
    const stray = await prisma.project.create({ data: { title: "Visitor's Wedding", invitedById: realAdmin.user.id } });
    await prisma.playlistSong.create({ data: { projectId: stray.id, listType: "RECEPTION_PLAYLIST", songName: "Zzyzx Road" } });
    await prisma.apiToken.create({
      data: { userId: client.userId, name: "visitor", tokenHash: await hashToken("rsp_visitor"), prefix: "rsp_visi", expiresAt: new Date(Date.now() + DEMO_TTL_MS) },
    });
    await prisma.calendarFeed.create({ data: { projectId: stray.id, token: "rsc_visitorvisitorvisitorvisitorvisi" } });
    for (const projectId of [stray.id, DEMO_MARKER_ID]) {
      await prisma.crewLink.create({ data: { projectId, name: "Visitor's DJ", tokenHash: `hash-${projectId}`, prefix: "rsr_visi", expiresAt: new Date(Date.now() + DEMO_TTL_MS) } });
    }
    await prisma.notification.create({ data: { userId: realAdmin.user.id, projectId: stray.id, type: "message.created", title: "Visitor note" } });
    const visitorHook = await prisma.webhookEndpoint.create({
      data: {
        url: "https://visitor.example.net/hook", events: "message.created", secret: "rsw_visitor", createdById: realAdmin.user.id,
        deliveries: { create: { eventId: "evt_visitor", eventType: "ping", payload: "{}", attemptLog: { create: { attempt: 1, statusCode: 500, durationMs: 1 } } } },
      },
    });
    const nowSec = Math.floor(Date.now() / 1000);
    await prisma.rateLimit.createMany({
      data: [
        { key: "api:ip:198.51.100.1", windowStart: nowSec - 7200, count: 3 },
        { key: "api:ip:198.51.100.2", windowStart: nowSec - 30, count: 3 },
      ],
    });

    await resetDemoData();

    expect(await prisma.project.findUnique({ where: { id: stray.id } })).toBeNull();
    expect(await prisma.apiToken.count()).toBe(0);
    expect(await prisma.calendarFeed.count()).toBe(0);
    expect(await prisma.crewLink.count()).toBe(0); // including the one on the rebuilt demo wedding
    expect(await prisma.notification.count({ where: { userId: realAdmin.user.id } })).toBe(0);
    expect(await prisma.webhookEndpoint.findUnique({ where: { id: visitorHook.id } })).toBeNull();
    expect(await prisma.webhookDelivery.count({ where: { eventId: "evt_visitor" } })).toBe(0);
    expect(await prisma.webhookAttempt.count()).toBe(3); // only the seeded example's log
    expect((await prisma.rateLimit.findMany()).map((r) => r.key)).toEqual(["api:ip:198.51.100.2"]);
    expect(await prisma.user.findUnique({ where: { id: realAdmin.user.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: visitor.id } })).toBeNull();
    expect(await prisma.account.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
    const kept = [...Object.values(DEMO_ACCOUNTS), realAdmin.user.email];
    expect(await prisma.user.count({ where: { email: { notIn: kept } } })).toBe(0);
    const admin = await demoActor(DEMO_ACCOUNTS.admin);
    expect(await search(admin, { q: "zzyzx" })).toEqual([]);
    const indexed = await prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*) AS n FROM "SearchIndex" WHERE "projectId" NOT IN (SELECT "id" FROM "Project")`,
    );
    expect(Number(indexed[0].n)).toBe(0);
  });

  it("only resets once the data is a day old", async () => {
    await resetDemoData();
    const song = await prisma.playlistSong.create({ data: { projectId: DEMO_MARKER_ID, listType: "RECEPTION_PLAYLIST", songName: "Kept" } });
    await ensureFreshDemoData();
    expect(await prisma.playlistSong.findUnique({ where: { id: song.id } })).not.toBeNull();

    await prisma.project.update({ where: { id: DEMO_MARKER_ID }, data: { createdAt: new Date(Date.now() - DEMO_TTL_MS - 1000) } });
    await ensureFreshDemoData();
    expect(await prisma.playlistSong.findUnique({ where: { id: song.id } })).toBeNull();
  });

  it("purges uploaded file blobs from KV during reset", async () => {
    await resetDemoData();
    const client = await demoActor(DEMO_ACCOUNTS.client);
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], "plan.pdf", {
      type: "application/pdf",
    });
    await uploadFile(client, DEMO_MARKER_ID, pdf);
    const kv = testEnv().PORTAL_FILES as { list(): Promise<{ keys: { name: string }[] }> };
    expect((await kv.list()).keys.length).toBe(1);

    await resetDemoData();
    expect((await kv.list()).keys.length).toBe(0);
  });
});

/**
 * Every table must be accounted for by the 24-hour reset. A table is covered
 * when a chain of ON DELETE CASCADE foreign keys (read from SQLite itself)
 * leads to something the reset deletes; anything else needs a line in
 * HANDLED_OTHERWISE saying why. A new table with neither fails here.
 */
describe("the reset covers every table", () => {
  const DELETED_BY_RESET: Record<string, string> = {
    Project: "prisma.project.deleteMany({}): every wedding",
    User: "every user except the admins named in ADMIN_EMAILS: the demo accounts, invited couples, and visitors' Google identities",
    StripeWebhookLog: "cleared directly by resetDemoData",
    WebhookEndpoint: "prisma.webhookEndpoint.deleteMany({}): endpoints belong to no project",
  };
  const HANDLED_OTHERWISE: Record<string, string> = {
    Meta: "the environment stamp the reset reads before deleting anything; clearing it would disarm that guard",
    RateLimit: "rows whose window ended over an hour ago are pruned (they hold client IPs)",
    VerificationToken: "Auth.js email sign-in tokens; the portal signs in with Google only, so nothing writes it",
    SearchIndex: "FTS5 index kept in sync by triggers: rows go with their source rows",
  };
  const INTERNAL = /^(sqlite_|_cf_|d1_migrations$|SearchIndex_)/;

  it("every table cascades from something the reset deletes, or says why not", async () => {
    const db = (globalThis as { __TEST_ENV__?: { DB: { prepare(q: string): { all<T>(): Promise<{ results: T[] }> } } } }).__TEST_ENV__!.DB;
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all<{ name: string }>()).results
      .map((t) => t.name)
      .filter((n) => !INTERNAL.test(n));
    const cascadesTo = new Map<string, string[]>();
    for (const t of tables) {
      const fks = (await db.prepare(`PRAGMA foreign_key_list("${t}")`).all<{ table: string; on_delete: string }>()).results;
      cascadesTo.set(t, fks.filter((f) => f.on_delete === "CASCADE").map((f) => f.table));
    }
    const covered = new Set(Object.keys(DELETED_BY_RESET));
    for (let grew = true; grew; ) {
      grew = false;
      for (const [t, parents] of cascadesTo) {
        if (!covered.has(t) && parents.some((p) => covered.has(p))) {
          covered.add(t);
          grew = true;
        }
      }
    }
    const unaccounted = tables.filter((t) => !covered.has(t) && !(t in HANDLED_OTHERWISE));
    expect(unaccounted, "tables the demo reset never clears: cascade them from Project/User, delete them in resetDemoData, or explain here").toEqual([]);
    for (const t of [...Object.keys(DELETED_BY_RESET), ...Object.keys(HANDLED_OTHERWISE)]) expect(tables, `${t} is listed but doesn't exist`).toContain(t);
    // Spot-check the closure: these only reach a root through another table.
    for (const t of ["InvoiceLineItem", "Payment", "WebhookAttempt", "CrewLink", "Notification"]) expect(covered.has(t), t).toBe(true);
    expect(await prisma.verificationToken.count()).toBe(0);
  });
});
