import { created, readJson, route } from "@/lib/api/route";
import { addCeremonyMusic } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/ceremony-music: add a custom ceremony music segment. */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addCeremonyMusic(actor, params.projectId, await readJson(request))),
);
