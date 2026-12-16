"use server";

import * as planning from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** Ceremony: thin wrappers over lib/services/planning.ts. */

export type CeremonyState = ActionResult;

const QUESTION_FIELDS = ["ceremonyWalkOutOrder", "ceremonyWirelessMic", "ceremonyOutdoors", "ceremonyOtherDetails"] as const;
const SEGMENT_FIELDS = ["customLabel", "songName", "songArtist", "notes"] as const;

export async function saveCeremonyQuestions(_prev: CeremonyState, formData: FormData): Promise<CeremonyState> {
  return planningAction("ceremony", (actor) =>
    planning.updatePlanningDetails(actor, formProjectId(formData), readForm(formData, QUESTION_FIELDS)),
  );
}

export async function updateCeremonySegment(id: string, formData: FormData): Promise<CeremonyState> {
  return planningAction("ceremony", (actor) =>
    planning.updateCeremonyMusic(actor, id, readForm(formData, SEGMENT_FIELDS)),
  );
}

export async function addCustomCeremonySegment(_prev: CeremonyState, formData: FormData): Promise<CeremonyState> {
  return planningAction("ceremony", (actor) =>
    planning.addCeremonyMusic(actor, formProjectId(formData), readForm(formData, SEGMENT_FIELDS)),
  );
}

export async function deleteCeremonySegment(id: string): Promise<CeremonyState> {
  return planningAction("ceremony", (actor) => planning.deleteCeremonyMusic(actor, id));
}
