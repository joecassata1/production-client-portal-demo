import { prisma } from "@/lib/db";
import { ok, route } from "@/lib/api/route";

/** GET /api/v1/me: who the API thinks you are. Handy for checking a token works. */
export const GET = route(async ({ actor }) => {
  if (actor.kind === "crew") return ok({ kind: "crew", projectId: actor.projectId });
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { id: true, email: true, firstName: true, lastName: true, role: true },
  });
  return ok({ kind: "user", ...user, viaToken: Boolean(actor.tokenId) });
}, { allowCrew: true });
