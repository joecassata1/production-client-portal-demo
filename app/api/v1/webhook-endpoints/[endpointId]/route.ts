import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteEndpoint, updateEndpoint } from "@/lib/services/webhooks";

type P = { endpointId: string };

/** PATCH /api/v1/webhook-endpoints/:endpointId { url?, events?, description?, active? } · DELETE (admin) */
export const PATCH = route<P>(async ({ actor, params, request }) => ok(await updateEndpoint(actor, params.endpointId, await readJson(request))));

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteEndpoint(actor, params.endpointId);
  return noContent();
});
