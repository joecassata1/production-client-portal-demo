"use server";

import * as planning from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** Itinerary: thin wrappers over lib/services/planning.ts. */

export type ItineraryState = ActionResult;

const FIELDS = ["time", "event", "notes"] as const;

export async function updateItineraryItem(id: string, formData: FormData): Promise<ItineraryState> {
  return planningAction("itinerary", (actor) => planning.updateItineraryItem(actor, id, readForm(formData, FIELDS)));
}

export async function addItineraryItem(_prev: ItineraryState, formData: FormData): Promise<ItineraryState> {
  return planningAction("itinerary", (actor) =>
    planning.addItineraryItem(actor, formProjectId(formData), readForm(formData, FIELDS)),
  );
}

export async function deleteItineraryItem(id: string): Promise<ItineraryState> {
  return planningAction("itinerary", (actor) => planning.deleteItineraryItem(actor, id));
}
