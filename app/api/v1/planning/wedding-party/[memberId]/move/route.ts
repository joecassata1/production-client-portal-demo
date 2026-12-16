import { ok, readJson, route } from "@/lib/api/route";
import { movePartyMember } from "@/lib/services/planning";

/** POST /api/v1/planning/wedding-party/:memberId/move ({ "direction": "up" | "down" }): returns the list in its new order. */
export const POST = route<{ memberId: string }>(async ({ actor, params, request }) =>
  ok(await movePartyMember(actor, params.memberId, await readJson(request))),
);
