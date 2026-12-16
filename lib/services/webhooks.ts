import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAdmin, found } from "@/lib/permissions";
import { callService } from "@/lib/service-bindings";
import { EVENT_TYPES, WEBHOOK_LIMITS } from "@/services/notifications/src/contract";
import { webhookUrlProblem } from "@/services/notifications/src/urls";
import type { Actor } from "./actor";
import { conflict, notFound, parseInput, ServiceError } from "./errors";
import { optionalText } from "./fields";
import { randomToken } from "./tokens";

/**
 * Outgoing webhooks, the admin side: register a URL, choose
 * events, see every delivery and attempt. Sending, signing, and retrying
 * belong to the notifications service.
 *
 * The signing secret is shown once, when the endpoint is created. It's
 * stored as-is because signing needs it (unlike API tokens, which are hashed).
 */

export const SECRET_PREFIX = "rsw_";

const endpointSelect = {
  id: true,
  url: true,
  description: true,
  events: true,
  secret: true,
  active: true,
  createdAt: true,
} as const;

type EndpointRow = { id: string; url: string; description: string | null; events: string; secret: string; active: boolean; createdAt: Date };

function toDto({ secret, events, ...e }: EndpointRow) {
  return { ...e, events: events.split(",").filter(Boolean), secretPrefix: secret.slice(0, SECRET_PREFIX.length + 4) };
}

function allowLocal(): boolean {
  const env = getCloudflareContext().env as unknown as Record<string, string | undefined>;
  return env.WEBHOOKS_ALLOW_LOCAL === "1";
}

function checkUrl(url: string) {
  const problem = webhookUrlProblem(url, { allowLocal: allowLocal() });
  if (problem) throw new ServiceError("VALIDATION", `url: ${problem}`, [{ path: "url", message: problem }]);
}

const eventsSchema = z.array(z.enum(EVENT_TYPES)).min(1, "Choose at least one event").max(EVENT_TYPES.length);

const createSchema = z
  .object({
    url: z.string({ error: "url is required" }).trim().min(1, "url is required"),
    description: optionalText(200).optional(),
    events: eventsSchema,
  })
  .strict();

export async function listEndpoints(actor: Actor) {
  assertAdmin(actor);
  const rows = await prisma.webhookEndpoint.findMany({ select: endpointSelect, orderBy: { createdAt: "desc" } });
  return rows.map(toDto);
}

export async function createEndpoint(actor: Actor, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(createSchema, input);
  checkUrl(d.url);
  if ((await prisma.webhookEndpoint.count()) >= WEBHOOK_LIMITS.maxEndpoints) {
    throw conflict(`The demo allows ${WEBHOOK_LIMITS.maxEndpoints} webhook endpoints. Delete one first.`);
  }
  const secret = randomToken(SECRET_PREFIX);
  const row = await prisma.webhookEndpoint.create({
    data: { url: d.url, description: d.description ?? null, events: [...new Set(d.events)].join(","), secret, createdById: actor.userId },
    select: endpointSelect,
  });
  return { ...toDto(row), secret };
}

const updateSchema = z
  .object({
    url: z.string().trim().min(1).optional(),
    description: optionalText(200).optional(),
    events: eventsSchema.optional(),
    active: z.boolean().optional(),
  })
  .strict();

export async function updateEndpoint(actor: Actor, id: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(updateSchema, input);
  found(await prisma.webhookEndpoint.findUnique({ where: { id }, select: { id: true } }), "Webhook endpoint");
  if (d.url !== undefined) checkUrl(d.url);
  const row = await prisma.webhookEndpoint.update({
    where: { id },
    data: {
      ...(d.url !== undefined ? { url: d.url } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.events !== undefined ? { events: [...new Set(d.events)].join(",") } : {}),
      ...(d.active !== undefined ? { active: d.active } : {}),
    },
    select: endpointSelect,
  });
  return toDto(row);
}

export async function deleteEndpoint(actor: Actor, id: string) {
  assertAdmin(actor);
  found(await prisma.webhookEndpoint.findUnique({ where: { id }, select: { id: true } }), "Webhook endpoint");
  await prisma.webhookEndpoint.delete({ where: { id } }); // deliveries and attempts go with it
  return { id };
}

const deliverySelect = {
  id: true,
  eventId: true,
  eventType: true,
  status: true,
  attempts: true,
  nextAttemptAt: true,
  lastAttemptAt: true,
  lastStatusCode: true,
  lastError: true,
  createdAt: true,
  attemptLog: {
    select: { attempt: true, statusCode: true, error: true, durationMs: true, createdAt: true },
    orderBy: { attempt: "asc" },
  },
} as const;

export async function listDeliveries(actor: Actor, endpointId: string, input: { limit?: number } = {}) {
  assertAdmin(actor);
  found(await prisma.webhookEndpoint.findUnique({ where: { id: endpointId }, select: { id: true } }), "Webhook endpoint");
  const limit = Math.min(Math.max(input.limit ?? 25, 1), 100);
  return prisma.webhookDelivery.findMany({
    where: { endpointId },
    select: deliverySelect,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

/** Send a "ping" to one endpoint now, and return how it went. */
export async function sendTestDelivery(actor: Actor, endpointId: string) {
  assertAdmin(actor);
  found(await prisma.webhookEndpoint.findUnique({ where: { id: endpointId }, select: { id: true } }), "Webhook endpoint");
  const result = await callService("NOTIFICATIONS", (n) => n.sendTest(endpointId));
  if (!result.ok) throw result.message === "Endpoint not found." ? notFound("Webhook endpoint") : conflict(result.message);
  return found(await prisma.webhookDelivery.findUnique({ where: { id: result.deliveryId }, select: deliverySelect }), "Delivery");
}
