"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { updateProject } from "@/lib/services/projects";

export type AdminActionState = ActionResult;

function revalidate(id: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/archive");
  revalidatePath(`/admin/projects/${id}`);
}

/**
 * Archive a wedding: hidden from the active admin list, and its couple
 * members lose portal access (lib/permissions.ts). Reversible.
 */
export async function archiveProject(id: string): Promise<AdminActionState> {
  const r = await runAsActor((actor) => updateProject(actor, id, { archived: true }));
  if (r.ok) revalidate(id);
  return r;
}

export async function unarchiveProject(id: string): Promise<AdminActionState> {
  const r = await runAsActor((actor) => updateProject(actor, id, { archived: false }));
  if (r.ok) revalidate(id);
  return r;
}
