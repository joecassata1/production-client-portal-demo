import { ok, readJson, route } from "@/lib/api/route";
import { getProject, updateProject } from "@/lib/services/projects";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId · PATCH (admin; `archived: true` archives it) */
export const GET = route<P>(async ({ actor, params }) => ok(await getProject(actor, params.projectId)));

export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateProject(actor, params.projectId, await readJson(request))),
);
