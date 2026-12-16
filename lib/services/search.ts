import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertUser } from "@/lib/permissions";
import type { Actor } from "./actor";
import { parseInput } from "./errors";

/**
 * Instant search across events, the day's itinerary, playlist songs,
 * messages, and vendors. The index is the FTS5 table
 * "SearchIndex", kept in sync by triggers (prisma/migrations/0003).
 *
 * Scope is enforced in the query itself: couples only ever match rows from
 * their own active projects; admins match everything.
 */

export const SEARCH_KINDS = ["event", "itinerary", "song", "message", "vendor"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** A run of text, and whether it's part of the match (for highlighting). */
export type Segment = { text: string; match: boolean };

export type SearchResult = {
  kind: SearchKind;
  id: string;
  projectId: string;
  projectTitle: string;
  title: Segment[];
  snippet: Segment[];
  /** Where this lives in the portal, for the signed-in viewer. */
  href: string;
};

const MAX_TERMS = 6;

/**
 * Turn what someone typed into a safe FTS5 query. Each word becomes a quoted
 * prefix term ("photog" → "photog"*), and every term must match. Quoting
 * means FTS5 operators (OR, NEAR, column filters) in the input are just
 * text, so nobody can inject query syntax.
 */
export function toFtsQuery(input: string): string | null {
  const terms = input
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TERMS);
  return terms.length ? terms.map((t) => `"${t}"*`).join(" ") : null;
}

// snippet() wraps matches in these control characters; splitSnippet turns
// them into segments so no HTML is ever built from user text.
const OPEN = "\u0002";
const CLOSE = "\u0003";

export function splitSnippet(raw: string): Segment[] {
  const out: Segment[] = [];
  let match = false;
  let buf = "";
  for (const ch of raw) {
    if (ch === OPEN || ch === CLOSE) {
      if (buf) out.push({ text: buf, match });
      buf = "";
      match = ch === OPEN;
    } else buf += ch;
  }
  if (buf) out.push({ text: buf, match });
  return out;
}

function hrefFor(kind: SearchKind, projectId: string, admin: boolean): string {
  const q = admin ? `?project=${projectId}` : "";
  switch (kind) {
    case "event":
    case "song":
      return `/client-portal/planning/events${q}`;
    case "itinerary":
      return `/client-portal/planning/itinerary${q}`;
    case "vendor":
      return `/client-portal/planning/general${q}`;
    case "message":
      return admin ? `/client-portal/admin/projects/${projectId}` : "/client-portal/messages";
  }
}

const querySchema = z.object({
  q: z.string({ error: "q is required" }).trim().min(2, "Type at least 2 characters").max(100),
  limit: z.number().int().min(1).max(50).default(20),
});

type Row = {
  kind: SearchKind;
  refId: string;
  projectId: string;
  projectTitle: string;
  title: string | null;
  snippet: string | null;
};

export async function search(actor: Actor, input: unknown): Promise<SearchResult[]> {
  assertUser(actor);
  const { q, limit } = parseInput(querySchema, input);
  const fts = toFtsQuery(q);
  if (!fts) return [];

  const admin = actor.role === "ADMIN";
  let projectIds: string[] = [];
  if (!admin) {
    const memberships = await prisma.projectMember.findMany({
      where: { userId: actor.userId, project: { archivedAt: null } },
      select: { projectId: true },
      take: 50,
    });
    projectIds = memberships.map((m) => m.projectId);
    if (projectIds.length === 0) return [];
  }

  // bm25 weights: the three unindexed columns count for nothing, a title
  // match counts five times a body match.
  const scope = admin ? "" : `AND "SearchIndex"."projectId" IN (${projectIds.map(() => "?").join(", ")})`;
  const rows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT "SearchIndex"."kind" AS kind, "SearchIndex"."refId" AS refId,
            "SearchIndex"."projectId" AS projectId, p."title" AS projectTitle,
            highlight("SearchIndex", 3, char(2), char(3)) AS title,
            snippet("SearchIndex", 4, char(2), char(3), '…', 12) AS snippet
       FROM "SearchIndex" JOIN "Project" p ON p."id" = "SearchIndex"."projectId"
      WHERE "SearchIndex" MATCH ? ${scope}
      ORDER BY bm25("SearchIndex", 0, 0, 0, 5.0, 1.0)
      LIMIT ?`,
    fts,
    ...projectIds,
    limit,
  );

  return rows.map((r) => ({
    kind: r.kind,
    id: r.refId,
    projectId: r.projectId,
    projectTitle: r.projectTitle,
    title: r.title ? splitSnippet(r.title) : [{ text: "Message", match: false }],
    snippet: splitSnippet((r.snippet ?? "").replace(/\s+/g, " ").trim()),
    href: hrefFor(r.kind, r.projectId, admin),
  }));
}
