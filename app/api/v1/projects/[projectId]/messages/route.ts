import { created, ok, queryNumber, readJson, route } from "@/lib/api/route";
import { listMessages, postMessage } from "@/lib/services/messages";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId/messages (?limit=, ?before=ISO time, ?category=) · POST (members and admins) */
export const GET = route<P>(async ({ actor, params, url }) =>
  ok(
    await listMessages(actor, params.projectId, {
      limit: queryNumber(url, "limit"),
      before: url.searchParams.get("before") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
    }),
  ),
);

export const POST = route<P>(async ({ actor, params, request }) =>
  created(await postMessage(actor, params.projectId, await readJson(request))),
);
