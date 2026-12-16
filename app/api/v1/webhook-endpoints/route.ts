import { created, ok, readJson, route } from "@/lib/api/route";
import { createEndpoint, listEndpoints } from "@/lib/services/webhooks";

/** GET /api/v1/webhook-endpoints · POST { url, events[], description? } (admin; the secret is returned once) */
export const GET = route(async ({ actor }) => ok(await listEndpoints(actor)));

export const POST = route(async ({ actor, request }) => created(await createEndpoint(actor, await readJson(request))));
