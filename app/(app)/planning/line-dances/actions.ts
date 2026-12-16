"use server";

import * as planning from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** Line Dances: thin wrappers over lib/services/planning.ts. */

export type LineDanceState = ActionResult;

export async function toggleLineDance(id: string, wanted: boolean): Promise<LineDanceState> {
  return planningAction("line-dances", (actor) => planning.updateLineDance(actor, id, { wanted }));
}

export async function addLineDance(_prev: LineDanceState, formData: FormData): Promise<LineDanceState> {
  return planningAction("line-dances", (actor) =>
    planning.addLineDance(actor, formProjectId(formData), readForm(formData, ["name"])),
  );
}

export async function deleteLineDance(id: string): Promise<LineDanceState> {
  return planningAction("line-dances", (actor) => planning.deleteLineDance(actor, id));
}
