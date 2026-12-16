import { noContent, route } from "@/lib/api/route";
import { revokeToken } from "@/lib/services/tokens";

/** DELETE /api/v1/tokens/:tokenId: revoke it. It stops working immediately. */
export const DELETE = route<{ tokenId: string }>(async ({ actor, params }) => {
  await revokeToken(actor, params.tokenId);
  return noContent();
});
