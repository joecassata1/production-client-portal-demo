import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { getSessionActor } from "@/lib/session";
import type { UserActor } from "@/lib/services/actor";

/**
 * Page-level auth checks.
 *
 * Next.js renders layouts and pages in parallel, so a role check in a layout
 * alone still lets the page's data out on `RSC: 1` requests. Every
 * protected page calls `requireActor()` or `requireAdmin()` at the top and
 * reads through service functions that enforce `assertAdmin` / `assertProjectRead`.
 */

export const requireActor = cache(async (): Promise<UserActor> => {
  const actor = await getSessionActor();
  if (!actor) redirect("/sign-in");
  return actor;
});

export const requireAdmin = cache(async (): Promise<UserActor> => {
  const actor = await requireActor();
  if (actor.role !== "ADMIN") redirect("/");
  return actor;
});
