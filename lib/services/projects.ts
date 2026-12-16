import "server-only";

import { z } from "zod";
import { DEMO_ACCOUNTS, DEMO_MARKER_ID } from "@/lib/demo";
import { prisma } from "@/lib/db";
import { assertAdmin, assertProjectRead, assertUser, found } from "@/lib/permissions";
import type { Actor } from "./actor";
import { conflict, parseInput } from "./errors";
import { isAdminEmail } from "@/lib/allowlist";
import { optionalDate, optionalText, requiredText } from "./fields";

/**
 * Projects (one wedding each). Admins create and manage them; couples read
 * the projects they're members of. There's no hard delete: archiving is the
 * delete, because a project cascades to every planning row, file, invoice,
 * and message it owns.
 */

export const PROJECT_STATUSES = ["LEAD", "BOOKED", "PLANNING", "COMPLETED", "CANCELED"] as const;

const projectSelect = {
  id: true,
  title: true,
  eventDate: true,
  venueName: true,
  venueCity: true,
  guestCount: true,
  status: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const projectFields = z.object({
  title: requiredText(200, "Title"),
  eventDate: optionalDate,
  venueName: optionalText(200),
  venueCity: optionalText(120),
  guestCount: z.number().int().min(1).max(10000).nullish(),
  status: z.enum(PROJECT_STATUSES),
});

// New projects start as leads. The default lives only here: on an update,
// a missing status must mean "unchanged", not "back to LEAD".
const createSchema = projectFields.extend({ status: projectFields.shape.status.default("LEAD") });

const updateSchema = projectFields
  .partial()
  .extend({ archived: z.boolean().optional() })
  .strict();

export type CreateProjectInput = z.input<typeof createSchema>;
export type UpdateProjectInput = z.input<typeof updateSchema>;

/** Only the seeded client can restore the demo wedding by opening their dashboard. */
export async function dashboardMembership(userId: string) {
  const active = () => prisma.projectMember.findFirst({
    where: { userId, project: { archivedAt: null } },
    include: { project: true },
    orderBy: { createdAt: "desc" },
  });
  const membership = await active();
  if (membership) return membership;

  const stamp = await prisma.meta.findUnique({ where: { key: "environment" } });
  if (stamp?.value !== "demo") return null;
  const restored = await prisma.project.updateMany({
    where: {
      id: DEMO_MARKER_ID,
      members: { some: { userId, user: { email: DEMO_ACCOUNTS.client } } },
    },
    data: { archivedAt: null },
  });
  return restored.count ? active() : null;
}

/** Admins: every project (active by default). Couples: their active memberships. */
export async function listProjects(actor: Actor, { archived = false }: { archived?: boolean } = {}) {
  assertUser(actor);
  if (actor.role === "ADMIN") {
    return prisma.project.findMany({
      where: { archivedAt: archived ? { not: null } : null },
      select: projectSelect,
      orderBy: [{ eventDate: "asc" }, { createdAt: "desc" }],
    });
  }
  return prisma.project.findMany({
    where: { archivedAt: null, members: { some: { userId: actor.userId } } },
    select: projectSelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function getProject(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  return found(
    await prisma.project.findUnique({ where: { id: projectId }, select: projectSelect }),
    "Project",
  );
}

export async function createProject(actor: Actor, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(createSchema, input);
  return prisma.project.create({
    data: {
      title: d.title,
      eventDate: d.eventDate,
      venueName: d.venueName,
      venueCity: d.venueCity,
      guestCount: d.guestCount ?? null,
      status: d.status,
      invitedById: actor.userId,
    },
    select: projectSelect,
  });
}

export async function updateProject(actor: Actor, projectId: string, input: unknown) {
  assertAdmin(actor);
  const { archived, ...fields } = parseInput(updateSchema, input);
  found(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }), "Project");
  return prisma.project.update({
    where: { id: projectId },
    data: {
      ...fields,
      ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }),
    },
    select: projectSelect,
  });
}

const inviteSchema = z.object({
  email: requiredText(200, "Email").toLowerCase().pipe(z.email("Enter a valid email")),
  firstName: requiredText(100, "First name"),
  lastName: optionalText(100),
});

/**
 * Add a couple login to a project. Creates the User if needed (they sign in
 * later with Google; the auth callback lets them in because the row exists)
 * and attaches them as a member. Idempotent.
 */
export async function inviteMember(actor: Actor, projectId: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(inviteSchema, input);
  // An admin address invited as a couple would sign in as a couple forever (role is set only at creation).
  if (isAdminEmail(d.email)) throw conflict("That address belongs to an admin and can't be invited as a couple.");
  found(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }), "Project");

  const user = await prisma.user.upsert({
    where: { email: d.email },
    create: {
      email: d.email,
      firstName: d.firstName,
      lastName: d.lastName,
      name: [d.firstName, d.lastName].filter(Boolean).join(" "),
      role: "COUPLE",
    },
    update: {},
  });
  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId, userId: user.id } },
    create: { projectId, userId: user.id, role: "OWNER" },
    update: {},
  });
  return { userId: user.id, email: user.email };
}

/** Admin dashboard read model: active weddings with member counts + archive count. */
export async function adminListProjects(actor: Actor) {
  assertAdmin(actor);
  const [projects, archivedCount] = await Promise.all([
    prisma.project.findMany({
      where: { archivedAt: null },
      orderBy: [{ eventDate: "asc" }, { createdAt: "desc" }],
      include: { _count: { select: { members: true } } },
    }),
    prisma.project.count({ where: { archivedAt: { not: null } } }),
  ]);
  return { projects, archivedCount };
}

/** Admin archive read model: archived weddings with member counts. */
export async function adminListArchivedProjects(actor: Actor) {
  assertAdmin(actor);
  return prisma.project.findMany({
    where: { archivedAt: { not: null } },
    orderBy: { archivedAt: "desc" },
    include: { _count: { select: { members: true } } },
  });
}

/** Admin project detail read model: full wedding overview (returns null if missing). */
export async function adminGetProjectDetail(actor: Actor, id: string) {
  assertAdmin(actor);
  return prisma.project.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: true },
        orderBy: { createdAt: "asc" },
      },
      details: true,
      partyMembers: { orderBy: { sortOrder: "asc" } },
      announcements: { orderBy: { sortOrder: "asc" } },
      playlistSongs: {
        orderBy: [{ listType: "asc" }, { sortOrder: "asc" }],
      },
      ceremonyMusic: { orderBy: { sortOrder: "asc" } },
      lineDances: { orderBy: { sortOrder: "asc" } },
      itineraryItems: { orderBy: { sortOrder: "asc" } },
      files: {
        orderBy: { createdAt: "desc" },
        include: {
          uploadedBy: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              role: true,
            },
          },
        },
      },
      invoices: {
        orderBy: { number: "desc" },
        include: {
          lineItems: { orderBy: { sortOrder: "asc" } },
          payments: { select: { outcome: true } },
        },
      },
      milestones: { orderBy: [{ dueAt: "asc" }, { sortOrder: "asc" }] },
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          author: {
            select: { firstName: true, lastName: true, email: true, role: true },
          },
        },
      },
    },
  });
}

