import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertUser, found } from "@/lib/permissions";
import type { Actor } from "./actor";
import { forbidden, parseInput } from "./errors";

/**
 * The bell. The notifications service writes these rows
 * (it decides who gets told); here people read their own and mark them read.
 */

const select = {
  id: true,
  projectId: true,
  type: true,
  title: true,
  body: true,
  href: true,
  readAt: true,
  createdAt: true,
} as const;

type Row = { id: string; projectId: string | null; type: string; title: string; body: string | null; href: string | null; readAt: Date | null; createdAt: Date };

function toDto({ readAt, ...n }: Row) {
  return { ...n, read: readAt !== null };
}

const listSchema = z
  .object({
    unread: z.boolean().optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict();

export async function listNotifications(actor: Actor, input: unknown = {}) {
  assertUser(actor);
  const { unread, limit } = parseInput(listSchema, input);
  const mine = { userId: actor.userId };
  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { ...mine, ...(unread ? { readAt: null } : {}) },
      select,
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.notification.count({ where: { ...mine, readAt: null } }),
  ]);
  return { items: items.map(toDto), unreadCount };
}

const readSchema = z.object({ read: z.boolean({ error: "read must be true or false" }) }).strict();

export async function setNotificationRead(actor: Actor, id: string, input: unknown) {
  assertUser(actor);
  const { read } = parseInput(readSchema, input);
  const n = found(await prisma.notification.findUnique({ where: { id }, select: { userId: true } }), "Notification");
  if (n.userId !== actor.userId) throw forbidden("That notification isn't yours.");
  const updated = await prisma.notification.update({ where: { id }, data: { readAt: read ? new Date() : null }, select });
  return toDto(updated);
}

export async function markAllNotificationsRead(actor: Actor) {
  assertUser(actor);
  const { count } = await prisma.notification.updateMany({ where: { userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
  return { updated: count };
}
