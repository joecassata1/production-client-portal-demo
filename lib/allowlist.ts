import "server-only";

import { prisma } from "@/lib/db";

/**
 * Who may sign in. Kept apart from lib/auth.ts
 * so the rule can be tested, and used by the demo reset, without loading
 * Auth.js.
 */

/**
 * ADMIN_EMAILS: comma-separated addresses auto-promoted to ADMIN on first
 * sign-in. Always allowed through the allowlist even if no User row exists
 * yet (so admins can bootstrap themselves).
 */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return adminEmails().includes(email.toLowerCase().trim());
}

/**
 * Invite-only allowlist. Two paths allowed:
 *  1. Email is in ADMIN_EMAILS env (admins can self-provision)
 *  2. A User row already exists for this email (couple was invited
 *     by an admin via /client-portal/admin/projects/[id])
 * Everyone else is rejected → Auth.js routes them to
 * /client-portal/sign-in?error=AccessDenied with a friendly message.
 * Demo Google sign-in bypasses registration entirely (lib/google-sign-in.ts).
 */
export async function signInAllowed(email?: string | null): Promise<boolean> {
  const emailAddr = email?.toLowerCase().trim();
  if (!emailAddr) return false;

  if (isAdminEmail(emailAddr)) return true;

  const existing = await prisma.user.findUnique({ where: { email: emailAddr } });
  if (!existing) {
    console.log("[auth] Rejected sign-in attempt — email not invited");
    return false;
  }
  return true;
}
