import { ok, queryNumber, route } from "@/lib/api/route";
import { listDeliveries } from "@/lib/services/webhooks";

/** GET /api/v1/webhook-endpoints/:endpointId/deliveries (?limit=): newest first, each with its attempt log (admin) */
export const GET = route<{ endpointId: string }>(async ({ actor, params, url }) => {
  const limit = queryNumber(url, "limit");
  return ok(await listDeliveries(actor, params.endpointId, { limit: typeof limit === "number" ? limit : undefined }));
});
