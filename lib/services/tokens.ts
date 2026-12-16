import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { DEMO_MARKER_ID, DEMO_TTL_MS, isDemoEmail } from "@/lib/demo";
import { assertUser, found } from "@/lib/permissions";
import { toRole, type Actor, type UserActor } from "./actor";
import { forbidden, parseInput } from "./errors";
import { requiredText } from "./fields";

/**
 * Personal API tokens.
 *
 * - A token is `rsp_` plus 32 random bytes (base64url). Only its SHA-256
 *   hash is stored, and the token is returned once, at creation.
 * - A plain SHA-256 is enough (no bcrypt): the token is 256 bits of
 *   randomness, so there's nothing to brute-force; slow hashes exist to
 *   protect low-entropy passwords.
 * - A token acts as its user, with the same permissions. Revoked or expired
 *   tokens stop working immediately.
 * - Demo accounts' tokens expire no later than the next 24-hour demo reset,
 *   and the reset deletes the demo users, which cascades to their tokens.
 */

export const TOKEN_PREFIX = "rsp_";
const DEFAULT_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `prefix` plus `bytes` random bytes, base64url: 32 bytes gives 43 characters. */
export function randomToken(prefix: string, bytes = 32): string {
  return prefix + base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A fresh random token with the given prefix, plus the hash to store. */
export async function mintToken(prefix: string): Promise<{ token: string; tokenHash: string }> {
  const token = randomToken(prefix);
  return { token, tokenHash: await hashToken(token) };
}

/** When the demo data (and so every demo account) is next wiped. */
async function demoResetAt(): Promise<Date> {
  const marker = await prisma.project.findUnique({
    where: { id: DEMO_MARKER_ID },
    select: { createdAt: true },
  });
  return new Date((marker?.createdAt.getTime() ?? Date.now()) + DEMO_TTL_MS);
}

const tokenSelect = {
  id: true,
  name: true,
  prefix: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

const createSchema = z
  .object({
    name: requiredText(80, "Name"),
    expiresInDays: z.number().int().min(1).max(365).default(DEFAULT_DAYS),
  })
  .strict();

/** Create a token for the actor. The raw token is in the result and nowhere else, ever. */
export async function createToken(actor: Actor, input: unknown) {
  assertUser(actor);
  if (actor.tokenId) throw forbidden("Create tokens from the portal, not with another token.");
  const d = parseInput(createSchema, input);
  const user = found(
    await prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true } }),
    "User",
  );

  let expiresAt = new Date(Date.now() + d.expiresInDays * DAY_MS);
  if (isDemoEmail(user.email)) {
    const reset = await demoResetAt();
    if (reset < expiresAt) expiresAt = reset;
  }

  const { token, tokenHash } = await mintToken(TOKEN_PREFIX);
  const record = await prisma.apiToken.create({
    data: { userId: actor.userId, name: d.name, tokenHash, prefix: token.slice(0, 8), expiresAt },
    select: tokenSelect,
  });
  return { token, record };
}

export type TokenStatus = "active" | "revoked" | "expired";

export function tokenStatus(t: { revokedAt: Date | null; expiresAt: Date }, now = Date.now()): TokenStatus {
  if (t.revokedAt) return "revoked";
  return t.expiresAt.getTime() <= now ? "expired" : "active";
}

/** The actor's own tokens, newest first, including revoked and expired ones. */
export async function listTokens(actor: Actor) {
  assertUser(actor);
  const rows = await prisma.apiToken.findMany({
    where: { userId: actor.userId },
    select: tokenSelect,
    orderBy: { createdAt: "desc" },
  });
  const now = Date.now();
  return rows.map((t) => ({ ...t, status: tokenStatus(t, now) }));
}

/** Revoke one of the actor's tokens. Revoking twice is fine. */
export async function revokeToken(actor: Actor, id: string) {
  assertUser(actor);
  const t = found(await prisma.apiToken.findUnique({ where: { id }, select: { userId: true } }), "Token");
  if (t.userId !== actor.userId) throw forbidden("That token belongs to someone else.");
  return prisma.apiToken.update({
    where: { id },
    data: { revokedAt: new Date() },
    select: tokenSelect,
  });
}

/** Only record "last used" this often, to save D1 writes on busy tokens. */
const LAST_USED_RESOLUTION_MS = 5 * 60 * 1000;

/**
 * Resolve a bearer token to the Actor it acts as, or null if it's unknown,
 * revoked, or expired.
 */
export async function verifyToken(token: string): Promise<UserActor | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: await hashToken(token) },
    select: { id: true, userId: true, expiresAt: true, revokedAt: true, lastUsedAt: true, user: { select: { role: true } } },
  });
  const now = Date.now();
  if (!row || row.revokedAt || row.expiresAt.getTime() <= now) return null;

  if (!row.lastUsedAt || now - row.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date(now) } });
  }
  return { kind: "user", userId: row.userId, role: toRole(row.user.role), tokenId: row.id };
}
