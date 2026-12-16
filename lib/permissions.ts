import "server-only";

import { prisma } from "@/lib/db";
import type { Actor, UserActor } from "@/lib/services/actor";
import { forbidden, notFound } from "@/lib/services/errors";

/**
 * Every access decision in the portal lives in this module: pages, server
 * actions, the REST API, and the crew view all ask it. The rules:
 *
 *  - Admins can see and change everything, archived projects included.
 *  - Couples can see their own projects (via ProjectMember) while the
 *    project isn't archived. They can post messages and upload files there,
 *    but only admins manage invoices, milestones, and projects.
 *  - Crew links can read one project's run-of-show. Services opt
 *    in to crew access explicitly; everything else refuses them.
 *
 * "Missing" and "not yours" are different errors (404 vs 403). Ids are
 * random cuids, so a 403 doesn't let anyone enumerate projects.
 */

/** Refuse crew links: this operation needs a signed-in person. */
export function assertUser(actor: Actor): asserts actor is UserActor {
  if (actor.kind !== "user") throw forbidden("Crew links can only read the run-of-show.");
}

/** Refuse anyone but an admin. */
export function assertAdmin(actor: Actor): asserts actor is UserActor & { role: "ADMIN" } {
  assertUser(actor);
  if (actor.role !== "ADMIN") throw forbidden("Only an admin can do this.");
}

/**
 * Throw unless `actor` may read `projectId`. NOT_FOUND when the project
 * doesn't exist, FORBIDDEN when it exists but isn't theirs (or is archived,
 * for couples). Crew links pass only with `allowCrew` and only for their
 * own project.
 */
export async function assertProjectRead(
  actor: Actor,
  projectId: string,
  { allowCrew = false }: { allowCrew?: boolean } = {},
): Promise<void> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { archivedAt: true },
  });
  if (!project) throw notFound("Project");

  if (actor.kind === "crew") {
    if (!allowCrew) throw forbidden("Crew links can only read the run-of-show.");
    if (actor.projectId !== projectId || project.archivedAt) throw forbidden();
    return;
  }
  if (actor.role === "ADMIN") return;
  if (project.archivedAt) throw forbidden("This wedding has been archived.");

  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: actor.userId } },
    select: { id: true },
  });
  if (!member) throw forbidden();
}

/**
 * Throw unless `actor` is a person who may contribute to `projectId`
 * (post messages, upload files): an admin, or a member while the project
 * is active. Returns the narrowed actor.
 */
export async function assertProjectMember(actor: Actor, projectId: string): Promise<UserActor> {
  assertUser(actor);
  await assertProjectRead(actor, projectId);
  return actor;
}

/** Helper for "the record exists but belongs to a project": 404 when missing. */
export function found<T>(record: T | null | undefined, what: string): T {
  if (!record) throw notFound(what);
  return record;
}
