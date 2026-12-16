import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAdmin, assertProjectRead, found } from "@/lib/permissions";
import type { Actor } from "./actor";
import { parseInput } from "./errors";
import { optionalDate, requiredText } from "./fields";

/**
 * The wedding timeline: milestones between booking and the day (deposit
 * due, planning sheet due, final walkthrough). Admins manage them; couples
 * read them.
 */

const milestoneSelect = {
  id: true,
  projectId: true,
  title: true,
  dueAt: true,
  done: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function listMilestones(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  return prisma.milestone.findMany({
    where: { projectId },
    select: milestoneSelect,
    orderBy: [{ dueAt: "asc" }, { sortOrder: "asc" }],
  });
}

const createSchema = z
  .object({ title: requiredText(200, "Title"), dueAt: optionalDate })
  .strict();

export async function createMilestone(actor: Actor, projectId: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(createSchema, input);
  await assertProjectRead(actor, projectId);
  const last = await prisma.milestone.findFirst({
    where: { projectId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  return prisma.milestone.create({
    data: { projectId, title: d.title, dueAt: d.dueAt, sortOrder: (last?.sortOrder ?? 0) + 10 },
    select: milestoneSelect,
  });
}

const updateSchema = z
  .object({
    title: requiredText(200, "Title").optional(),
    dueAt: optionalDate.optional(),
    done: z.boolean().optional(),
  })
  .strict();

export async function updateMilestone(actor: Actor, id: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(updateSchema, input);
  found(await prisma.milestone.findUnique({ where: { id }, select: { id: true } }), "Milestone");
  return prisma.milestone.update({
    where: { id },
    data: {
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.dueAt !== undefined ? { dueAt: d.dueAt } : {}),
      ...(d.done !== undefined ? { done: d.done } : {}),
    },
    select: milestoneSelect,
  });
}

export async function toggleMilestone(actor: Actor, id: string) {
  assertAdmin(actor);
  const m = found(await prisma.milestone.findUnique({ where: { id }, select: { done: true } }), "Milestone");
  return updateMilestone(actor, id, { done: !m.done });
}

export async function deleteMilestone(actor: Actor, id: string) {
  assertAdmin(actor);
  const m = found(await prisma.milestone.findUnique({ where: { id }, select: { projectId: true } }), "Milestone");
  await prisma.milestone.delete({ where: { id } });
  return { id, projectId: m.projectId };
}
