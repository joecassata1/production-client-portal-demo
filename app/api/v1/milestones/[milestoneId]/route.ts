import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteMilestone, updateMilestone } from "@/lib/services/timeline";

type P = { milestoneId: string };

/** PATCH /api/v1/milestones/:milestoneId (admin: title, dueAt, done) · DELETE (admin) */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateMilestone(actor, params.milestoneId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteMilestone(actor, params.milestoneId);
  return noContent();
});
