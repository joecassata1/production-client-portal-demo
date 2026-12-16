import { created, ok, readJson, route } from "@/lib/api/route";
import { createProject, listProjects } from "@/lib/services/projects";

/** GET /api/v1/projects (?archived=true for admins) · POST /api/v1/projects (admin) */
export const GET = route(async ({ actor, url }) =>
  ok(await listProjects(actor, { archived: url.searchParams.get("archived") === "true" })),
);

export const POST = route(async ({ actor, request }) => created(await createProject(actor, await readJson(request))));
