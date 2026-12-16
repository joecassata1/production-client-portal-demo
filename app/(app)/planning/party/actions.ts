"use server";

import * as planning from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** Wedding Party: thin wrappers over lib/services/planning.ts. */

export type PartyState = ActionResult;

const FIELDS = ["bridesmaidName", "groomsmanName", "title", "songName", "songArtist", "notes"] as const;

export async function setAnnounceWeddingParty(projectId: string, value: boolean): Promise<PartyState> {
  return planningAction("party", (actor) =>
    planning.updatePlanningDetails(actor, projectId, { announceWeddingParty: value }),
  );
}

export async function addPartyMember(_prev: PartyState, formData: FormData): Promise<PartyState> {
  return planningAction("party", (actor) =>
    planning.addPartyMember(actor, formProjectId(formData), readForm(formData, FIELDS)),
  );
}

export async function updatePartyMember(id: string, formData: FormData): Promise<PartyState> {
  return planningAction("party", (actor) => planning.updatePartyMember(actor, id, readForm(formData, FIELDS)));
}

export async function deletePartyMember(id: string): Promise<PartyState> {
  return planningAction("party", (actor) => planning.deletePartyMember(actor, id));
}

export async function movePartyMember(id: string, direction: "up" | "down"): Promise<PartyState> {
  return planningAction("party", (actor) => planning.movePartyMember(actor, id, { direction }));
}
