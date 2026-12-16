import { created, readJson, route } from "@/lib/api/route";
import { addPartyMember } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/wedding-party: add someone to the wedding party introductions. */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addPartyMember(actor, params.projectId, await readJson(request))),
);
