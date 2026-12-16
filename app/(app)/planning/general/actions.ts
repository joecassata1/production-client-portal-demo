"use server";

import { updatePlanningDetails } from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** General Info: a thin wrapper over lib/services/planning.ts. */

export type GeneralState = ActionResult;

const FIELDS = [
  "weddingDate",
  "contactPhone",
  "contactEmail",
  "brideFirstName",
  "brideLastName",
  "groomFirstName",
  "groomLastName",
  "receptionVenueName",
  "receptionVenueAddress",
  "ceremonyVenueName",
  "ceremonyVenueAddress",
  "venueManagerName",
  "venueManagerPhone",
  "venueManagerEmail",
  "photographerName",
  "photographerEmail",
  "videographerName",
  "videographerEmail",
  "guestCount",
  "earliestArrival",
  "djArrival",
  "linenColor",
  "generalNotes",
] as const;

export async function saveGeneralInfo(_prev: GeneralState, formData: FormData): Promise<GeneralState> {
  return planningAction("general", (actor) =>
    updatePlanningDetails(actor, formProjectId(formData), readForm(formData, FIELDS)),
  );
}
