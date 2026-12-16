import { created, ok, publicOrigin, readJson, route } from "@/lib/api/route";
import { createCrewLink, listCrewLinks } from "@/lib/services/crew";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId/crew-links · POST { name, expiresInDays? } (admin; the link is returned once) */
export const GET = route<P>(async ({ actor, params }) => ok(await listCrewLinks(actor, params.projectId)));

export const POST = route<P>(async ({ actor, params, request }) =>
  created(await createCrewLink(actor, params.projectId, await readJson(request), publicOrigin(request))),
);
