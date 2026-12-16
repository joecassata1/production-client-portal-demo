import { created, route } from "@/lib/api/route";
import { sendTestDelivery } from "@/lib/services/webhooks";

/** POST /api/v1/webhook-endpoints/:endpointId/test: send a signed "ping" now and return the delivery (admin) */
export const POST = route<{ endpointId: string }>(async ({ actor, params }) => created(await sendTestDelivery(actor, params.endpointId)));
