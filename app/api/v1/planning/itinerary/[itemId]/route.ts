import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteItineraryItem, updateItineraryItem } from "@/lib/services/planning";

type P = { itemId: string };

/** PATCH /api/v1/planning/itinerary/:itemId (time, event, notes) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateItineraryItem(actor, params.itemId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteItineraryItem(actor, params.itemId);
  return noContent();
});
