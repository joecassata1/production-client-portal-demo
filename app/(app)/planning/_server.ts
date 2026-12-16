import "server-only";

import { revalidatePath } from "next/cache";
import { assertProjectMember } from "@/lib/permissions";
import type { UserActor } from "@/lib/services/actor";
import { ServiceError } from "@/lib/services/errors";
import { formToObject } from "@/lib/services/fields";
import { listProjects } from "@/lib/services/projects";
import { getSessionActor, runAsActor, type ActionResult } from "@/lib/session";

/**
 * Glue between the planning tabs and lib/services/planning.ts, which holds
 * every rule (who may edit, validation, which rows can be deleted). Pages
 * use resolvePlanningProject; server actions use readForm + planningAction.
 */

/**
 * Which wedding's sheet a tab page shows, or null (the page redirects).
 * Admins name one with ?project= (any wedding, archived included). Couples
 * get their own active wedding; a ?project= that isn't theirs is refused.
 */
export async function resolvePlanningProject(
  searchParams: Promise<{ project?: string }>,
): Promise<{ actor: UserActor; projectId: string } | null> {
  const actor = await getSessionActor();
  if (!actor) return null;
  const { project } = await searchParams;
  if (project) {
    try {
      await assertProjectMember(actor, project);
      return { actor, projectId: project };
    } catch (err) {
      if (err instanceof ServiceError) return null;
      throw err;
    }
  }
  if (actor.role === "ADMIN") return null;
  const [own] = await listProjects(actor);
  return own ? { actor, projectId: own.id } : null;
}

/** Yes/no questions arrive from a <select> as "true", "false", or "". */
const YES_NO_FIELDS = new Set([
  "announceWeddingParty",
  "takeAudienceRequests",
  "announceLastCall",
  "announceShuttle",
  "ceremonyWirelessMic",
  "ceremonyOutdoors",
]);

/**
 * A planning form's FormData in the service's JSON shape, keeping only the
 * named fields: blank becomes null, yes/no becomes a boolean, and digits
 * become a number. Anything else in the form (the hidden projectId, Next's
 * own `$ACTION_` fields) never reaches the service's strict schema, and a
 * field the form didn't render stays out, so it isn't changed.
 */
export function readForm(formData: FormData, fields: readonly string[]): Record<string, unknown> {
  const form = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const name of fields) {
    if (!(name in form)) continue;
    const value = form[name];
    if (YES_NO_FIELDS.has(name)) out[name] = value === "true" ? true : value === "false" ? false : null;
    else if (name === "guestCount" && value !== null && /^\d+$/.test(value)) out[name] = Number(value);
    else out[name] = value;
  }
  return out;
}

/** The hidden projectId on an "add" form. The service checks the caller may edit it. */
export const formProjectId = (formData: FormData) => String(formData.get("projectId") ?? "");

/**
 * The body of every planning server action: run the service call as the
 * signed-in user, refresh the tab, and hand the form `{ ok, message }`. A
 * validation error shows its field's own message ("Song name is required"),
 * without the field-name prefix the API adds.
 */
export async function planningAction(
  tab: string,
  fn: (actor: UserActor) => Promise<unknown>,
): Promise<ActionResult> {
  const r = await runAsActor(fn);
  if (!r.ok) return { ok: false, message: Object.values(r.fieldErrors)[0] ?? r.message };
  revalidatePath(`/planning/${tab}`);
  return { ok: true };
}
