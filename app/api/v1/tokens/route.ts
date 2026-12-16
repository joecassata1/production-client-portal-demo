import { created, ok, readJson, route } from "@/lib/api/route";
import { createToken, listTokens } from "@/lib/services/tokens";

/**
 * GET /api/v1/tokens: your tokens (never the secrets).
 * POST /api/v1/tokens: create one. The response carries the token itself,
 * the only time it's ever shown. Creating a token needs a session, not
 * another token.
 */
export const GET = route(async ({ actor }) => ok(await listTokens(actor)));

export const POST = route(async ({ actor, request }) => {
  const { token, record } = await createToken(actor, await readJson(request));
  return created({ ...record, token });
});
