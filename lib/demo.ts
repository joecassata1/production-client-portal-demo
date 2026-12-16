/**
 * Constants for the public demo, shared by the
 * one-click logins (lib/demo-login.ts), the 24-hour reset
 * (lib/demo-seed.ts), and anything that must not outlive a reset (API
 * tokens). No imports, so services and tests can use it freely.
 */
export const DEMO_ACCOUNTS = {
  admin: "demo-admin@example.com",
  client: "demo-client@example.com",
} as const;

export type DemoRole = keyof typeof DEMO_ACCOUNTS;

/** The Riley & Sam project doubles as the reset timestamp (its createdAt). */
export const DEMO_MARKER_ID = "demoresetmarker00000001";

/** Demo data is wiped and reseeded once it's older than this. */
export const DEMO_TTL_MS = 24 * 60 * 60 * 1000;

export function isDemoEmail(email: string | null | undefined): boolean {
  return Object.values(DEMO_ACCOUNTS).includes((email ?? "").toLowerCase() as never);
}
