import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteLineDance, updateLineDance } from "@/lib/services/planning";

type P = { lineDanceId: string };

/** PATCH /api/v1/planning/line-dances/:lineDanceId (turn it on or off; only added ones can be deleted) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateLineDance(actor, params.lineDanceId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteLineDance(actor, params.lineDanceId);
  return noContent();
});
