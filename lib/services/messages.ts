import { COMPANY } from "@/lib/portal";
import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/notify";
import { assertAdmin, assertProjectMember, assertProjectRead } from "@/lib/permissions";
import type { Actor } from "./actor";
import { parseInput } from "./errors";
import { requiredText } from "./fields";

/**
 * A project's message thread. Everyone on the project (and admins) reads the
 * whole thread and can post. Messages can't be edited or deleted: the thread
 * is the record of what was agreed.
 */

export const MESSAGE_CATEGORIES = [
  "GENERAL",
  "MUSIC",
  "TIMELINE",
  "BILLING",
  "LOGISTICS",
] as const;

export type MessageCategory = (typeof MESSAGE_CATEGORIES)[number];

const messageSelect = {
  id: true,
  projectId: true,
  body: true,
  category: true,
  createdAt: true,
  authorId: true,
  author: { select: { firstName: true, lastName: true, email: true, role: true } },
} as const;

type MessageRow = {
  id: string;
  projectId: string;
  body: string;
  category: string;
  createdAt: Date;
  authorId: string | null;
  author: { firstName: string | null; lastName: string | null; email: string; role: string } | null;
};

/** What the thread shows as the author: the business name for admins, the person's name otherwise. */
export function authorName(author: MessageRow["author"]): string | null {
  if (!author) return null;
  if (author.role === "ADMIN") return COMPANY;
  return [author.firstName, author.lastName].filter(Boolean).join(" ") || author.email;
}

function toMessage(m: MessageRow) {
  return {
    id: m.id,
    projectId: m.projectId,
    body: m.body,
    category: m.category as MessageCategory,
    createdAt: m.createdAt,
    authorId: m.authorId,
    authorName: authorName(m.author),
  };
}

export type Message = ReturnType<typeof toMessage>;

const listSchema = z.object({
  limit: z.number().int().min(1).max(200).default(100),
  before: z.iso.datetime({ offset: true }).optional(),
  category: z.enum(MESSAGE_CATEGORIES).optional(),
});

/** Oldest first. `before` pages back through long threads. */
export async function listMessages(actor: Actor, projectId: string, query: unknown = {}) {
  await assertProjectRead(actor, projectId);
  const q = parseInput(listSchema, query);
  const newestFirst = await prisma.message.findMany({
    where: {
      projectId,
      ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      ...(q.category ? { category: q.category } : {}),
    },
    select: messageSelect,
    orderBy: { createdAt: "desc" },
    take: q.limit,
  });
  return newestFirst.reverse().map(toMessage);
}

const postSchema = z
  .object({
    body: requiredText(4000, "A message"),
    category: z.enum(MESSAGE_CATEGORIES).default("GENERAL"),
  })
  .strict();

export async function postMessage(actor: Actor, projectId: string, input: unknown) {
  const author = await assertProjectMember(actor, projectId);
  const d = parseInput(postSchema, input);
  const message = await prisma.message.create({
    data: { projectId, authorId: author.userId, body: d.body, category: d.category },
    select: messageSelect,
  });
  const result = toMessage(message);
  await publishEvent({
    type: "message.created",
    projectId,
    actorUserId: author.userId,
    audience: "everyone",
    title: `New message from ${result.authorName ?? "someone on your wedding"}`,
    body: d.body.length > 140 ? `${d.body.slice(0, 139)}…` : d.body,
    href: { couple: "/client-portal/messages", admin: `/client-portal/admin/projects/${projectId}` },
    data: { projectId, messageId: result.id },
  });
  return result;
}

/** Admin inbox read model: active weddings ordered by latest message, plus the selected thread. */
export async function adminInbox(actor: Actor, requestedProjectId?: string) {
  assertAdmin(actor);
  const projects = await prisma.project.findMany({
    where: { archivedAt: null },
    select: {
      id: true,
      title: true,
      messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, createdAt: true } },
    },
  });
  projects.sort(
    (a, b) => (b.messages[0]?.createdAt.getTime() ?? 0) - (a.messages[0]?.createdAt.getTime() ?? 0),
  );
  const selected = projects.find((p) => p.id === requestedProjectId) ?? projects[0] ?? null;
  const messages = selected
    ? await prisma.message.findMany({
        where: { projectId: selected.id },
        orderBy: { createdAt: "asc" },
        select: messageSelect,
      })
    : [];
  return { projects, selected, messages };
}
