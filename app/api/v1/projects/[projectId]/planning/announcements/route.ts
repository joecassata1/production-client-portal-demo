import { created, readJson, route } from "@/lib/api/route";
import { addAnnouncement } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/announcements: add a custom announced moment. */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addAnnouncement(actor, params.projectId, await readJson(request))),
);
