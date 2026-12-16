import { created, ok, readJson, route } from "@/lib/api/route";
import { createMilestone, listMilestones } from "@/lib/services/timeline";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId/timeline (milestones) · POST (admin) */
export const GET = route<P>(async ({ actor, params }) => ok(await listMilestones(actor, params.projectId)));

export const POST = route<P>(async ({ actor, params, request }) =>
  created(await createMilestone(actor, params.projectId, await readJson(request))),
);
