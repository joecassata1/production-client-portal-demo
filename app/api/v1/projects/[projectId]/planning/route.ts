import { ok, readJson, route } from "@/lib/api/route";
import { getPlanningSheet, updatePlanningDetails } from "@/lib/services/planning";

type P = { projectId: string };

/**
 * GET /api/v1/projects/:projectId/planning: the whole planning sheet in one read.
 * PATCH: change any of its single answers (names, venues, the yes/no questions).
 */
export const GET = route<P>(async ({ actor, params }) => ok(await getPlanningSheet(actor, params.projectId)));

export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updatePlanningDetails(actor, params.projectId, await readJson(request))),
);
