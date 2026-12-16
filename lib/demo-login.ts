import { portalCookies } from "./portal-cookies";
import "server-only";

import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { DEMO_ACCOUNTS, type DemoRole } from "@/lib/demo";

/**
 * One-click sign-in for the public portal demo: the "Explore the demo" button on /client-portal/sign-in and the
 * header's Admin/Client switch. Recruiters explore without any account.
 *
 * SECURITY: this skips authentication, so it is tightly scoped:
 *  - enabled only when PORTAL_DEMO === "1" (set on the demo Worker only);
 *  - it can only sign into the two seeded demo accounts below, never an
 *    arbitrary user id or email;
 *  - those accounts only ever see seeded, fictional data.
 */
export { DEMO_ACCOUNTS, type DemoRole };

export function isDemoLoginEnabled(): boolean {
  return process.env.PORTAL_DEMO === "1";
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // demo sessions last a day

/** Mint a database session for a demo account and set Auth.js's session cookie. */
export async function createDemoSession(role: DemoRole): Promise<boolean> {
  if (!isDemoLoginEnabled()) return false;
  const user = await prisma.user.findUnique({ where: { email: DEMO_ACCOUNTS[role] } });
  if (!user) return false;

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const sessionToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({ data: { sessionToken, userId: user.id, expires } });

  const { name, options } = portalCookies().sessionToken;
  (await cookies()).set(name, sessionToken, { ...options, expires });
  return true;
}
