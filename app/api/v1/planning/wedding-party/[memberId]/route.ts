import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deletePartyMember, updatePartyMember } from "@/lib/services/planning";

type P = { memberId: string };

/** PATCH /api/v1/planning/wedding-party/:memberId (names, title, walk-in song, notes) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updatePartyMember(actor, params.memberId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deletePartyMember(actor, params.memberId);
  return noContent();
});
