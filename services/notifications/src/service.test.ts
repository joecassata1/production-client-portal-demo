import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { makeProject, makeUser, seedWorld, setupTestDb, testEnv } from "../../../test/db";
import { clockNow, deferredWork, fakeWebhookFetch, settle, testClock, webhookAnswers, webhookRequests } from "../../../test/fake-webhooks";
import { MAX_ATTEMPTS, RETRY_AFTER_SEC, WEBHOOK_LIMITS, type PortalEvent } from "./contract";
import { notificationsApi, type NotificationsEnv } from "./service";
import { signPayload, verifySignature } from "./signing";
import { webhookUrlProblem } from "./urls";

// The notifications service on its own, against a real in-memory D1.
// The network is a fake receiver (test/fake-webhooks.ts), and time is a clock tests can move.

setupTestDb();

const api = () =>
  notificationsApi(testEnv() as unknown as NotificationsEnv, {
    fetch: fakeWebhookFetch,
    waitUntil: (work) => deferredWork.push(work),
    now: clockNow,
  });

// security-gate: ignore fake test fixture, not a real secret
const SECRET = "rsw_test_secret_for_the_service_suite";

async function endpoint(events: string, extra: { active?: boolean; url?: string } = {}) {
  return prisma.webhookEndpoint.create({
    data: { url: extra.url ?? "https://hooks.example.com/portal-events", events, secret: SECRET, active: extra.active ?? true },
  });
}

function event(projectId: string, over: Partial<PortalEvent> = {}): PortalEvent {
  return {
    type: "message.created",
    projectId,
    actorUserId: null,
    audience: "everyone",
    title: "New message from Riley",
    body: "Hello",
    href: { couple: "/client-portal/messages", admin: `/client-portal/admin/projects/${projectId}` },
    data: { projectId, messageId: "cmessagemessagemessage01" },
    ...over,
  };
}

const deliveries = () => prisma.webhookDelivery.findMany({ include: { attemptLog: { orderBy: { attempt: "asc" } } }, orderBy: { createdAt: "asc" } });

describe("who gets told", () => {
  it("everyone on the project and every admin, except the person who acted, each with their own link", async () => {
    const { admin, couple, project } = await seedWorld();
    const partner = await makeUser("COUPLE", "Sam");
    await prisma.projectMember.create({ data: { projectId: project.id, userId: partner.user.id } });
    const secondAdmin = await makeUser("ADMIN", "Second");

    const r = await api().publish(event(project.id, { actorUserId: couple.user.id }));
    expect(r).toEqual({ notified: 3, queued: 0 });
    const rows = await prisma.notification.findMany({ orderBy: { userId: "asc" } });
    expect(rows.map((n) => n.userId).sort()).toEqual([admin.user.id, partner.user.id, secondAdmin.user.id].sort());
    expect(rows.find((n) => n.userId === partner.user.id)?.href).toBe("/client-portal/messages");
    expect(rows.find((n) => n.userId === admin.user.id)?.href).toBe(`/client-portal/admin/projects/${project.id}`);
    expect(rows.every((n) => n.readAt === null && n.type === "message.created" && n.projectId === project.id)).toBe(true);
  });

  it("'couple' and 'admins' audiences, and never another couple", async () => {
    const { admin, couple, other, project } = await seedWorld();
    await api().publish(event(project.id, { type: "invoice.sent", audience: "couple", actorUserId: admin.user.id }));
    await api().publish(event(project.id, { type: "payment.received", audience: "admins" }));
    const byType = async (type: string) => (await prisma.notification.findMany({ where: { type } })).map((n) => n.userId);
    expect(await byType("invoice.sent")).toEqual([couple.user.id]);
    expect(await byType("payment.received")).toEqual([admin.user.id]);
    expect(await prisma.notification.count({ where: { userId: other.user.id } })).toBe(0);
  });
});

describe("outgoing webhooks", () => {
  it("queues only for active endpoints that asked for the event, and sends a signed request", async () => {
    const { project } = await seedWorld();
    const wanted = await endpoint("message.created,invoice.sent");
    await endpoint("invoice.sent");
    await endpoint("message.created", { active: false });

    expect((await api().publish(event(project.id))).queued).toBe(1);
    await settle();

    expect(webhookRequests).toHaveLength(1);
    const [req] = webhookRequests;
    expect(req.url).toBe(wanted.url);
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.headers["portal-event"]).toBe("message.created");
    expect(await verifySignature(SECRET, req.body, req.headers["portal-signature"])).toBe(true);
    const body = JSON.parse(req.body);
    expect(body).toMatchObject({ id: expect.stringMatching(/^evt_/), type: "message.created", data: { projectId: project.id } });
    expect(req.headers["portal-event-id"]).toBe(body.id);

    const [d] = await deliveries();
    expect(d).toMatchObject({ status: "SUCCEEDED", attempts: 1, lastStatusCode: 200, lastError: null, nextAttemptAt: null });
    expect(d.attemptLog).toEqual([expect.objectContaining({ attempt: 1, statusCode: 200, error: null })]);
    expect(req.headers["portal-delivery"]).toBe(d.id);
  });

  it("retries a failure with backoff, then succeeds; every attempt is logged", async () => {
    const { project } = await seedWorld();
    await endpoint("message.created");
    webhookAnswers.push(500);
    await api().publish(event(project.id));
    await settle();

    let [d] = await deliveries();
    expect(d).toMatchObject({ status: "PENDING", attempts: 1, lastStatusCode: 500, lastError: "HTTP 500" });
    expect(d.nextAttemptAt!.getTime() - clockNow()).toBeGreaterThan((RETRY_AFTER_SEC[0] - 5) * 1000);

    expect((await api().deliverPending()).attempted).toBe(0); // not due yet
    testClock.offsetMs += RETRY_AFTER_SEC[0] * 1000 + 1000;
    expect(await api().deliverPending()).toMatchObject({ attempted: 1, succeeded: 1 });

    [d] = await deliveries();
    expect(d).toMatchObject({ status: "SUCCEEDED", attempts: 2, lastStatusCode: 200 });
    expect(d.attemptLog.map((a) => a.statusCode)).toEqual([500, 200]);
    // Same event on every attempt, so the receiver can drop a duplicate.
    expect(new Set(webhookRequests.map((r) => r.headers["portal-event-id"])).size).toBe(1);
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts`, async () => {
    const { project } = await seedWorld();
    await endpoint("message.created");
    webhookAnswers.push(...Array(MAX_ATTEMPTS).fill(503));
    await api().publish(event(project.id));
    await settle();
    for (const wait of RETRY_AFTER_SEC) {
      testClock.offsetMs += wait * 1000 + 1000;
      await api().deliverPending();
    }
    const [d] = await deliveries();
    expect(d).toMatchObject({ status: "FAILED", attempts: MAX_ATTEMPTS, nextAttemptAt: null });
    expect(d.attemptLog).toHaveLength(MAX_ATTEMPTS);
    testClock.offsetMs += 24 * 60 * 60 * 1000;
    expect((await api().deliverPending()).attempted).toBe(0);
  });

  it("logs network errors, timeouts, and redirects as failures", async () => {
    const { project } = await seedWorld();
    await endpoint("message.created");
    webhookAnswers.push("network-error", "timeout", 302);
    await api().publish(event(project.id));
    await settle();
    for (const wait of RETRY_AFTER_SEC.slice(0, 2)) {
      testClock.offsetMs += wait * 1000 + 1000;
      await api().deliverPending();
    }
    const [d] = await deliveries();
    expect(d.attemptLog.map((a) => a.error)).toEqual([
      "Couldn't connect: fetch failed",
      `No response within ${WEBHOOK_LIMITS.timeoutMs / 1000}s`,
      "HTTP 302",
    ]);
  });

  it("stops deliveries to an endpoint that was turned off", async () => {
    const { project } = await seedWorld();
    const e = await endpoint("message.created");
    webhookAnswers.push(500);
    await api().publish(event(project.id));
    await settle();
    await prisma.webhookEndpoint.update({ where: { id: e.id }, data: { active: false } });
    testClock.offsetMs += 10 * 60 * 1000;
    await api().deliverPending();
    expect(webhookRequests).toHaveLength(1);
    expect((await deliveries())[0]).toMatchObject({ status: "FAILED", lastError: "Endpoint turned off" });
  });

  it("sends each due delivery once, even when two runs overlap", async () => {
    const { project } = await seedWorld();
    await endpoint("message.created");
    webhookAnswers.push(500);
    await api().publish(event(project.id));
    await settle();
    testClock.offsetMs += RETRY_AFTER_SEC[0] * 1000 + 1000;
    await Promise.all([api().deliverPending(), api().deliverPending(), api().deliverPending()]);
    expect(webhookRequests).toHaveLength(2); // the first attempt, plus exactly one retry
  });

  it("won't send to a URL that isn't allowed any more", async () => {
    const { project } = await seedWorld();
    await endpoint("message.created", { url: "http://hooks.example.com/plain-http" });
    await api().publish(event(project.id));
    await settle();
    expect(webhookRequests).toHaveLength(0);
    expect((await deliveries())[0].attemptLog[0].error).toBe("Webhook URLs must use https://.");
  });

  it("respects the demo's daily cap", async () => {
    const { project } = await seedWorld();
    const e = await endpoint("message.created");
    const d = await prisma.webhookDelivery.create({ data: { endpointId: e.id, eventId: "evt_cap", eventType: "message.created", payload: "{}", status: "SUCCEEDED" } });
    await prisma.webhookAttempt.createMany({ data: Array.from({ length: WEBHOOK_LIMITS.maxAttemptsPerDay }, (_, i) => ({ deliveryId: d.id, attempt: i + 1, statusCode: 200, durationMs: 1 })) });
    await api().publish(event(project.id));
    await settle();
    expect(webhookRequests).toHaveLength(0);
    expect((await prisma.webhookDelivery.findFirst({ where: { eventId: { not: "evt_cap" } } }))?.status).toBe("PENDING");
  });

  it("sends a test ping to one endpoint on request", async () => {
    const e = await endpoint("invoice.sent");
    await endpoint("invoice.sent");
    const r = await api().sendTest(e.id);
    expect(r).toMatchObject({ ok: true });
    expect(webhookRequests).toHaveLength(1);
    expect(JSON.parse(webhookRequests[0].body)).toMatchObject({ type: "ping", data: { endpointId: e.id } });
    expect(await api().sendTest("cmissingmissingmissing000")).toEqual({ ok: false, message: "Endpoint not found." });
    await prisma.webhookEndpoint.update({ where: { id: e.id }, data: { active: false } });
    expect(await api().sendTest(e.id)).toEqual({ ok: false, message: "Turn the endpoint on first." });
  });
});

describe("milestone reminders (the cron)", () => {
  const inDays = (n: number) => new Date(clockNow() + n * 24 * 60 * 60 * 1000);

  it("reminds the couple and admins once about milestones due within 3 days", async () => {
    const { admin, couple, project } = await seedWorld();
    await endpoint("milestone.due");
    const soon = await prisma.milestone.create({ data: { projectId: project.id, title: "Final walkthrough call", dueAt: inDays(2) } });
    await prisma.milestone.create({ data: { projectId: project.id, title: "Far off", dueAt: inDays(30) } });
    await prisma.milestone.create({ data: { projectId: project.id, title: "Already done", dueAt: inDays(1), done: true } });

    const first = await api().runScheduled();
    expect(first.reminders).toBe(2);
    const rows = await prisma.notification.findMany({ where: { type: "milestone.due" } });
    expect(rows.map((n) => n.userId).sort()).toEqual([admin.user.id, couple.user.id].sort());
    expect(rows[0].title).toMatch(/^Due [A-Z][a-z]{2} \d{1,2}: Final walkthrough call$/);
    expect(rows.find((n) => n.userId === couple.user.id)?.href).toBe("/client-portal/timeline");
    expect(webhookRequests).toHaveLength(1);
    expect(JSON.parse(webhookRequests[0].body)).toMatchObject({ id: `evt_milestone_due_${soon.id}`, data: { milestoneId: soon.id } });

    testClock.offsetMs += 5 * 60 * 1000;
    await api().runScheduled();
    expect(await prisma.notification.count({ where: { type: "milestone.due" } })).toBe(2);
    expect(await prisma.webhookDelivery.count()).toBe(1);
  });

  it("skips archived weddings", async () => {
    const project = await makeProject("Old & Done", [], { archivedAt: new Date() });
    await prisma.milestone.create({ data: { projectId: project.id, title: "Balance due", dueAt: inDays(1) } });
    expect((await api().runScheduled()).reminders).toBe(0);
  });
});

describe("signatures and URLs (pure)", () => {
  it("a receiver's check fails for a changed body, a wrong secret, or an old timestamp", async () => {
    const now = Math.floor(Date.now() / 1000);
    const header = await signPayload(SECRET, '{"a":1}', now);
    expect(header).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(await verifySignature(SECRET, '{"a":1}', header)).toBe(true);
    expect(await verifySignature(SECRET, '{"a":2}', header)).toBe(false);
    expect(await verifySignature("rsw_other", '{"a":1}', header)).toBe(false);
    expect(await verifySignature(SECRET, '{"a":1}', await signPayload(SECRET, '{"a":1}', now - 600))).toBe(false);
    expect(await verifySignature(SECRET, '{"a":1}', null)).toBe(false);
  });

  it("allows https hostnames only, never the portal itself", () => {
    expect(webhookUrlProblem("https://hooks.example.com/x")).toBeNull();
    expect(webhookUrlProblem("http://hooks.example.com/x")).toMatch(/https/);
    expect(webhookUrlProblem("https://user:pass@hooks.example.com")).toMatch(/credentials/);
    expect(webhookUrlProblem("https://10.0.0.5/x")).toMatch(/IP address/);
    expect(webhookUrlProblem("https://[::1]/x")).toMatch(/Local/);
    expect(webhookUrlProblem("https://joeycassata.com/api")).toMatch(/itself/);
    expect(webhookUrlProblem("not a url")).toMatch(/full URL/);
    expect(webhookUrlProblem("http://localhost:9999/hook")).toMatch(/Local/);
    expect(webhookUrlProblem("http://localhost:9999/hook", { allowLocal: true })).toBeNull();
  });
});
