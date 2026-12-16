"use server";

import { signIn } from "@/lib/auth";

/** Start Google OAuth; the signIn callback (lib/allowlist.ts) enforces the invite list. */
export async function signInWithGoogle(): Promise<void> {
  await signIn("google", { redirectTo: "/client-portal" });
}
