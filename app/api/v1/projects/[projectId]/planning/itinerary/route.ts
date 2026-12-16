import { created, readJson, route } from "@/lib/api/route";
import { addItineraryItem } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/itinerary: add a time slot to the day's itinerary. */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addItineraryItem(actor, params.projectId, await readJson(request))),
);
