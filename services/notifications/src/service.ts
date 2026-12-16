import { COMPANY } from "../../../lib/portal";
import type { DeliveryReport, EventType, NotificationsRpc, PortalEvent, PublishResult } from "./contract";
import { MAX_ATTEMPTS, RETRY_AFTER_SEC, SIGNATURE_HEADER, WEBHOOK_LIMITS } from "./contract";
import { signPayload } from "./signing";
import { webhookUrlProblem } from "./urls";

/**
 * The notifications service (decisions 004 and 009). It owns:
 *
 *  - who gets told about an event (the audience rule), and the bell's rows;
 *  - outgoing webhooks: queueing, signing, sending, retrying with backoff,
 *    and logging every attempt;
 *  - the scheduled work: retries, and "milestone due" reminders.
 *
 * The app owns everything else about these rows: admins register endpoints
 * through the app, and people read and dismiss notifications through it.
 * Timestamps are written in Prisma's format ("...+00:00") so both sides agree.
 */

export type NotificationsEnv = {
  DB: D1Database;
  /** Local development only: lets webhooks go to http://localhost. */
  WEBHOOKS_ALLOW_LOCAL?: string;
};

export type NotificationsDeps = {
  fetch?: typeof fetch;
  /** Work to finish after answering (a Worker's ctx.waitUntil). */
  waitUntil?: (work: Promise<unknown>) => void;
  now?: () => number;
};

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 10; // deliveries per run: each costs ~3 subrequests, and the Free plan allows 50
const LEASE_MS = 60_000; // a claimed delivery is left alone this long

const ts = (ms: number) => new Date(ms).toISOString().replace("Z", "+00:00");

/** A cuid-shaped id ("c" + 24 base-36 characters), so the API's id checks accept it. */
export function newId(): string {
  return "c" + Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => (b % 36).toString(36)).join("");
}

type Recipient = { id: string; role: string };
type Endpoint = { id: string; events: string };
type Due = { id: string; eventId: string; eventType: string; payload: string; attempts: number; url: string; secret: string };

export function notificationsApi(env: NotificationsEnv, deps: NotificationsDeps = {}): NotificationsRpc & { runScheduled(): Promise<{ reminders: number; delivery: DeliveryReport }> } {
  const db = env.DB;
  const now = deps.now ?? Date.now;
  const send = deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const later = deps.waitUntil ?? ((work: Promise<unknown>) => void work.catch(() => {}));
  const allowLocal = env.WEBHOOKS_ALLOW_LOCAL === "1";

  async function admins(): Promise<Recipient[]> {
    return (await db.prepare(`SELECT "id", "role" FROM "User" WHERE "role" = 'ADMIN'`).all<Recipient>()).results;
  }

  async function coupleMembers(projectIds: string[]): Promise<(Recipient & { projectId: string })[]> {
    if (projectIds.length === 0) return [];
    return (
      await db
        .prepare(
          `SELECT u."id" AS "id", u."role" AS "role", m."projectId" AS "projectId"
             FROM "ProjectMember" m JOIN "User" u ON u."id" = m."userId"
            WHERE u."role" = 'COUPLE' AND m."projectId" IN (${projectIds.map(() => "?").join(", ")})`,
        )
        .bind(...projectIds)
        .all<Recipient & { projectId: string }>()
    ).results;
  }

  /** The audience rule: couples on the project and/or every admin, never the person who acted. */
  function audience(event: Pick<PortalEvent, "audience" | "actorUserId">, couple: Recipient[], adminList: Recipient[]) {
    const pool = [...(event.audience !== "admins" ? couple : []), ...(event.audience !== "couple" ? adminList : [])];
    const seen = new Set<string>();
    return pool.filter((r) => r.id !== event.actorUserId && !seen.has(r.id) && seen.add(r.id));
  }

  function notificationRow(event: PortalEvent, r: Recipient, at: number, dedupeKey: string | null = null) {
    return db
      .prepare(
        `INSERT OR IGNORE INTO "Notification" ("id", "userId", "projectId", "type", "title", "body", "href", "dedupeKey", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(newId(), r.id, event.projectId, event.type, event.title, event.body ?? null, r.role === "ADMIN" ? event.href.admin : event.href.couple, dedupeKey, ts(at));
  }

  async function subscribedEndpoints(): Promise<Endpoint[]> {
    return (await db.prepare(`SELECT "id", "events" FROM "WebhookEndpoint" WHERE "active" = 1`).all<Endpoint>()).results;
  }

  /** Queue one event for every active endpoint that asked for its type. Returns the new delivery ids. */
  function queue(type: EventType | "ping", data: PortalEvent["data"], endpoints: Endpoint[], at: number, eventId = `evt_${newId().slice(1)}`) {
    const wanted = type === "ping" ? endpoints : endpoints.filter((e) => e.events.split(",").map((s) => s.trim()).includes(type));
    const payload = JSON.stringify({ id: eventId, type, created: new Date(at).toISOString(), data });
    const rows = wanted.map((e) => ({ id: newId(), endpointId: e.id }));
    const statements = rows.map((r) =>
      db
        .prepare(
          `INSERT INTO "WebhookDelivery" ("id", "endpointId", "eventId", "eventType", "payload", "status", "attempts", "nextAttemptAt", "createdAt")
           VALUES (?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)`,
        )
        .bind(r.id, r.endpointId, eventId, type, payload, ts(at), ts(at)),
    );
    return { ids: rows.map((r) => r.id), statements };
  }

  async function attempt(d: Due, report: DeliveryReport): Promise<void> {
    const at = now();
    // Claim it first. The cron and an immediate send can overlap; only one wins.
    const claim = await db
      .prepare(`UPDATE "WebhookDelivery" SET "nextAttemptAt" = ? WHERE "id" = ? AND "status" = 'PENDING' AND "attempts" = ? AND "nextAttemptAt" <= ?`)
      .bind(ts(at + LEASE_MS), d.id, d.attempts, ts(at))
      .run();
    if (!claim.meta.changes) return;
    report.attempted++;

    const attemptNo = d.attempts + 1;
    const started = Date.now();
    let statusCode: number | null = null;
    let error: string | null = webhookUrlProblem(d.url, { allowLocal });
    if (!error) {
      try {
        const timestampSec = Math.floor(at / 1000);
        const res = await send(d.url, {
          method: "POST",
          redirect: "manual", // a redirect counts as a failure, as it does for Stripe
          signal: AbortSignal.timeout(WEBHOOK_LIMITS.timeoutMs),
          headers: {
            "content-type": "application/json",
            "user-agent": "ClientPortal-Webhooks/1.0",
            "portal-event": d.eventType,
            "portal-event-id": d.eventId,
            "portal-delivery": d.id,
            [SIGNATURE_HEADER.toLowerCase()]: await signPayload(d.secret, d.payload, timestampSec),
          },
          body: d.payload,
        });
        statusCode = res.status;
        await res.body?.cancel();
        if (res.status < 200 || res.status >= 300) error = `HTTP ${res.status}`;
      } catch (err) {
        const e = err as Error;
        error = e.name === "TimeoutError" ? `No response within ${WEBHOOK_LIMITS.timeoutMs / 1000}s` : `Couldn't connect: ${e.message}`.slice(0, 200);
      }
    }

    const status = error === null ? "SUCCEEDED" : attemptNo >= MAX_ATTEMPTS ? "FAILED" : "PENDING";
    const next = status === "PENDING" ? ts(at + RETRY_AFTER_SEC[attemptNo - 1] * 1000) : null;
    await db.batch([
      db
        .prepare(`INSERT INTO "WebhookAttempt" ("id", "deliveryId", "attempt", "statusCode", "error", "durationMs", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(newId(), d.id, attemptNo, statusCode, error, Date.now() - started, ts(at)),
      db
        .prepare(
          `UPDATE "WebhookDelivery" SET "status" = ?, "attempts" = ?, "nextAttemptAt" = ?, "lastAttemptAt" = ?, "lastStatusCode" = ?, "lastError" = ? WHERE "id" = ?`,
        )
        .bind(status, attemptNo, next, ts(at), statusCode, error, d.id),
    ]);
    if (status === "SUCCEEDED") report.succeeded++;
    else if (status === "FAILED") report.gaveUp++;
    else report.retrying++;
  }

  /** Send what's due (or just `only`), within the batch size and the daily cap. */
  async function deliverDue(only?: string[]): Promise<DeliveryReport> {
    const report: DeliveryReport = { attempted: 0, succeeded: 0, retrying: 0, gaveUp: 0 };
    const at = now();
    // Deliveries to an endpoint that was turned off stop here instead of flooding it later.
    await db
      .prepare(
        `UPDATE "WebhookDelivery" SET "status" = 'FAILED', "lastError" = 'Endpoint turned off'
          WHERE "status" = 'PENDING' AND "endpointId" IN (SELECT "id" FROM "WebhookEndpoint" WHERE "active" = 0)`,
      )
      .run();
    const today = await db.prepare(`SELECT count(*) AS n FROM "WebhookAttempt" WHERE "createdAt" >= ?`).bind(ts(at - DAY)).first<{ n: number }>();
    const budget = Math.min(BATCH, WEBHOOK_LIMITS.maxAttemptsPerDay - (today?.n ?? 0));
    if (budget <= 0) return report;
    const filter = only?.length ? `AND d."id" IN (${only.map(() => "?").join(", ")})` : "";
    const due = (
      await db
        .prepare(
          `SELECT d."id" AS "id", d."eventId" AS "eventId", d."eventType" AS "eventType", d."payload" AS "payload",
                  d."attempts" AS "attempts", e."url" AS "url", e."secret" AS "secret"
             FROM "WebhookDelivery" d JOIN "WebhookEndpoint" e ON e."id" = d."endpointId"
            WHERE d."status" = 'PENDING' AND e."active" = 1 AND d."nextAttemptAt" <= ? ${filter}
            ORDER BY d."nextAttemptAt" LIMIT ?`,
        )
        .bind(ts(at), ...(only ?? []), budget)
        .all<Due>()
    ).results;
    await Promise.all(due.map((d) => attempt(d, report)));
    return report;
  }

  /** "Coming up" reminders for milestones due within 3 days (or up to a day late), once per person. */
  async function milestoneReminders(): Promise<number> {
    const at = now();
    const due = (
      await db
        .prepare(
          `SELECT m."id" AS "id", m."title" AS "title", m."dueAt" AS "dueAt", m."projectId" AS "projectId", p."title" AS "projectTitle"
             FROM "Milestone" m JOIN "Project" p ON p."id" = m."projectId"
            WHERE m."done" = 0 AND m."dueAt" IS NOT NULL AND m."dueAt" >= ? AND m."dueAt" <= ? AND p."archivedAt" IS NULL
            ORDER BY m."dueAt" LIMIT 20`,
        )
        .bind(ts(at - DAY), ts(at + 3 * DAY))
        .all<{ id: string; title: string; dueAt: string; projectId: string; projectTitle: string }>()
    ).results;
    if (due.length === 0) return 0;

    const [adminList, couples, endpoints] = await Promise.all([admins(), coupleMembers([...new Set(due.map((m) => m.projectId))]), subscribedEndpoints()]);
    const eventIds = due.map((m) => `evt_milestone_due_${m.id}`);
    const alreadyQueued = new Set(
      (
        await db
          // security-gate: ignore only ? placeholders are interpolated; values are bound
          .prepare(`SELECT DISTINCT "eventId" FROM "WebhookDelivery" WHERE "eventId" IN (${eventIds.map(() => "?").join(", ")})`)
          .bind(...eventIds)
          .all<{ eventId: string }>()
      ).results.map((r) => r.eventId),
    );

    const statements: D1PreparedStatement[] = [];
    let notifications = 0;
    for (const m of due) {
      const when = new Date(m.dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      const event: PortalEvent = {
        type: "milestone.due",
        projectId: m.projectId,
        actorUserId: null,
        audience: "everyone",
        title: `Due ${when}: ${m.title}`,
        body: m.projectTitle,
        href: { couple: "/client-portal/timeline", admin: `/client-portal/admin/projects/${m.projectId}` },
        data: { projectId: m.projectId, milestoneId: m.id, title: m.title, dueAt: m.dueAt },
      };
      for (const r of audience(event, couples.filter((c) => c.projectId === m.projectId), adminList)) {
        statements.push(notificationRow(event, r, at, `milestone.due:${m.id}:${r.id}`));
        notifications++;
      }
      const eventId = `evt_milestone_due_${m.id}`;
      if (!alreadyQueued.has(eventId)) statements.push(...queue("milestone.due", event.data, endpoints, at, eventId).statements);
    }
    if (statements.length) await db.batch(statements);
    return notifications;
  }

  return {
    async publish(event: PortalEvent): Promise<PublishResult> {
      const at = now();
      const [couple, adminList, endpoints] = await Promise.all([
        event.audience !== "admins" ? coupleMembers([event.projectId]) : Promise.resolve([]),
        event.audience !== "couple" ? admins() : Promise.resolve([]),
        subscribedEndpoints(),
      ]);
      const people = audience(event, couple, adminList);
      const queued = queue(event.type, event.data, endpoints, at);
      const statements = [...people.map((r) => notificationRow(event, r, at)), ...queued.statements];
      if (statements.length) await db.batch(statements);
      // First attempt right away, after answering; the cron retries anything that fails.
      if (queued.ids.length) later(deliverDue(queued.ids));
      return { notified: people.length, queued: queued.ids.length };
    },

    async sendTest(endpointId: string) {
      const endpoint = await db.prepare(`SELECT "id", "events", "active" FROM "WebhookEndpoint" WHERE "id" = ?`).bind(endpointId).first<Endpoint & { active: number }>();
      if (!endpoint) return { ok: false as const, message: "Endpoint not found." };
      if (!endpoint.active) return { ok: false as const, message: "Turn the endpoint on first." };
      const at = now();
      const queued = queue("ping", { endpointId, message: `Test delivery from the ${COMPANY} portal.` }, [endpoint], at);
      await db.batch(queued.statements);
      await deliverDue(queued.ids); // wait for it, so the admin sees the result straight away
      return { ok: true as const, deliveryId: queued.ids[0] };
    },

    deliverPending: () => deliverDue(),

    /** The cron's job (every 5 minutes): reminders first, so their deliveries go out in the same run, plus prune expired rate-limit IP rows. */
    async runScheduled() {
      const reminders = await milestoneReminders();
      const delivery = await deliverDue();
      const cutoffSec = Math.floor(now() / 1000) - 3600;
      await db.prepare(`DELETE FROM "RateLimit" WHERE "windowStart" < ?`).bind(cutoffSec).run();
      return { reminders, delivery };
    },
  };
}
