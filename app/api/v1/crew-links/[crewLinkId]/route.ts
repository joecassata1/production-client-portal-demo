import { noContent, route } from "@/lib/api/route";
import { revokeCrewLink } from "@/lib/services/crew";

/** DELETE /api/v1/crew-links/:crewLinkId: turn a crew link off (admin). It stops working at once. */
export const DELETE = route<{ crewLinkId: string }>(async ({ actor, params }) => {
  await revokeCrewLink(actor, params.crewLinkId);
  return noContent();
});
