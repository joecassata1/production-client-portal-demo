"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { formToObject } from "@/lib/services/fields";
import * as timeline from "@/lib/services/timeline";

/** Milestone actions: thin wrappers over lib/services/timeline.ts (admin-only). */

export type MilestoneState = ActionResult;

function revalidate(projectId: string) {
  revalidatePath("/timeline");
  revalidatePath(`/admin/projects/${projectId}`);
}

export async function addMilestone(
  projectId: string,
  _prev: MilestoneState,
  formData: FormData,
): Promise<MilestoneState> {
  const { title, dueAt } = formToObject(formData);
  const r = await runAsActor((actor) => timeline.createMilestone(actor, projectId, { title: title ?? "", dueAt }));
  if (r.ok) revalidate(projectId);
  return r;
}

export async function toggleMilestone(id: string): Promise<MilestoneState> {
  const r = await runAsActor((actor) => timeline.toggleMilestone(actor, id));
  if (r.ok) revalidate(r.value.projectId);
  return r;
}

export async function deleteMilestone(id: string): Promise<MilestoneState> {
  const r = await runAsActor((actor) => timeline.deleteMilestone(actor, id));
  if (r.ok) revalidate(r.value.projectId);
  return r;
}
