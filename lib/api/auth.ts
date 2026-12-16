import { COMPANY } from "@/lib/portal";
import "server-only";

import { getSessionActor } from "@/lib/session";
import type { Actor } from "@/lib/services/actor";
import { ServiceError } from "@/lib/services/errors";
import { CREW_PREFIX, verifyCrewToken } from "@/lib/services/crew";
import { verifyToken } from "@/lib/services/tokens";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Who's calling the API: a bearer token if there's an Authorization header
 * (a personal `rsp_` token, or an `rsr_` crew link), otherwise the portal's
 * session cookie. Throws UNAUTHORIZED if neither.
 *
 * Cookie-authenticated writes must be same-origin. The session cookie is
 * SameSite=Lax (browsers don't send it on cross-site POSTs) and JSON bodies
 * force a CORS preflight, so this Origin check is a second line of defense
 * against cross-site request forgery. Bearer tokens aren't sent
 * automatically by browsers, so they don't need it.
 */
export async function authenticate(request: Request): Promise<Actor> {
  const header = request.headers.get("authorization");
  if (header !== null) {
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) throw new ServiceError("UNAUTHORIZED", "Use the header Authorization: Bearer <token>.");
    if (match[1].startsWith(CREW_PREFIX)) {
      const crew = await verifyCrewToken(match[1]);
      if (!crew) throw new ServiceError("UNAUTHORIZED", `This crew link has expired or been turned off. Ask ${COMPANY} for a new one.`);
      return crew;
    }
    const actor = await verifyToken(match[1]);
    if (!actor) throw new ServiceError("UNAUTHORIZED", "That token is invalid, expired, or revoked.");
    return actor;
  }

  const actor = await getSessionActor();
  if (!actor) throw new ServiceError("UNAUTHORIZED", "Sign in, or send Authorization: Bearer <token>.");

  if (!SAFE_METHODS.has(request.method)) {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      throw new ServiceError("FORBIDDEN", "Cross-site requests with a session cookie are refused.");
    }
  }
  return actor;
}
