import { ok, route } from "@/lib/api/route";
import { getRunOfShow } from "@/lib/services/crew";

/**
 * GET /api/v1/projects/:projectId/run-of-show: the night in one read.
 * The one project route a crew link may call; the crew page is built on it alone.
 */
export const GET = route<{ projectId: string }>(async ({ actor, params }) => ok(await getRunOfShow(actor, params.projectId)), { allowCrew: true });
