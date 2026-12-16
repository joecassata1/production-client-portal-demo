import { created, readJson, route } from "@/lib/api/route";
import { addLineDance } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/line-dances: add a line dance (it starts out wanted). */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addLineDance(actor, params.projectId, await readJson(request))),
);
