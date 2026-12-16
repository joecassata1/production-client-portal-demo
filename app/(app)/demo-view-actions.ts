"use server";

import { actionUrl } from "@/lib/action-url";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isDemoEmail, type DemoRole } from "@/lib/demo";
import { createDemoSession, isDemoLoginEnabled } from "@/lib/demo-login";
import { ensureFreshDemoData } from "@/lib/demo-seed";

/** Demo only: switch the signed-in demo visitor between the admin and client accounts. */
export async function switchDemoView(role: DemoRole): Promise<void> {
  const session = await auth();
  if (!isDemoLoginEnabled() || !isDemoEmail(session?.user?.email)) redirect(actionUrl(""));
  // Avoid redundant marker-check D1 round trips on every switch; seed only if the demo user is missing.
  let ok = await createDemoSession(role);
  if (!ok) {
    await ensureFreshDemoData();
    ok = await createDemoSession(role);
  }
  if (!ok) redirect(actionUrl("/sign-in?error=Configuration"));
  // Land directly on the target dashboard to skip an extra /client-portal -> /client-portal/admin redirect.
  redirect(actionUrl(role === "admin" ? "/admin" : ""));
}
