import "server-only";

import { clientIp, consumeRateLimit, type RateLimitResult } from "@/lib/rate-limit";
import type { Actor } from "@/lib/services/actor";
import { forbidden, HTTP_STATUS, ServiceError } from "@/lib/services/errors";
import { authenticate } from "./auth";

/**
 * The wrapper every /api/v1 route handler goes through, so each endpoint is
 * only its own logic. In order:
 *
 *  1. Rate limit by IP (all callers, signed in or not).
 *  2. Authenticate: bearer token or session cookie (lib/api/auth.ts).
 *  3. Rate limit by token, when a token was used.
 *  4. Refuse crew links unless the route allows them.
 *  5. Check path ids look like ids (400 before any lookup).
 *  6. Run the handler; turn a ServiceError into the standard error body.
 *
 * Success bodies are `{ "data": ... }`; errors are
 * `{ "error": { "code", "message", "details"? } }` (see openapi.yaml).
 */

export const LIMITS = {
  windowSec: 60,
  perIp: 120, // requests per minute from one IP
  perToken: 60, // requests per minute with one token
};

const ID_PATTERN = /^[a-z0-9]{20,40}$/;

type Params = Record<string, string>;

export type RouteContext<P extends Params> = {
  actor: Actor;
  params: P;
  request: Request;
  url: URL;
};

export type RouteOptions = { allowCrew?: boolean };

export function route<P extends Params = Params>(
  handler: (ctx: RouteContext<P>) => Promise<Response>,
  options: RouteOptions = {},
) {
  return async (request: Request, context?: { params?: Promise<P> }): Promise<Response> => {
    const limits: RateLimitResult[] = [];
    try {
      limits.push(await consumeRateLimit(`api:ip:${clientIp(request.headers)}`, LIMITS.perIp, LIMITS.windowSec));
      assertUnderLimit(limits);

      const actor = await authenticate(request);
      if (actor.tokenId) {
        limits.push(await consumeRateLimit(`api:token:${actor.tokenId}`, LIMITS.perToken, LIMITS.windowSec));
        assertUnderLimit(limits);
      }
      if (actor.kind === "crew" && !options.allowCrew) {
        throw forbidden("Crew links can only read the run-of-show.");
      }

      // Routes without a [segment] get no params from Next (undefined, not {}).
      const params = ((await context?.params) ?? {}) as P;
      for (const [name, value] of Object.entries(params)) {
        if (!ID_PATTERN.test(value)) throw new ServiceError("BAD_REQUEST", `Malformed ${name} in the URL.`);
      }

      const response = await handler({ actor, params, request, url: new URL(request.url) });
      return withRateHeaders(response, limits);
    } catch (err) {
      return withRateHeaders(errorResponse(err), limits);
    }
  };
}

function assertUnderLimit(limits: RateLimitResult[]) {
  const last = limits[limits.length - 1];
  if (!last.ok) {
    throw new ServiceError("RATE_LIMITED", `Too many requests. Try again in ${last.retryAfterSec} seconds.`);
  }
}

/** Report the tightest limit that applied to this request. */
function withRateHeaders(response: Response, limits: RateLimitResult[]): Response {
  if (limits.length === 0) return response;
  const tightest = limits.reduce((a, b) => (b.remaining < a.remaining ? b : a));
  response.headers.set("X-RateLimit-Limit", String(tightest.limit));
  response.headers.set("X-RateLimit-Remaining", String(tightest.remaining));
  if (!tightest.ok) response.headers.set("Retry-After", String(tightest.retryAfterSec));
  return response;
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ServiceError) {
    const body: { code: string; message: string; details?: unknown } = {
      code: err.code.toLowerCase(),
      message: err.message,
    };
    if (err.details !== undefined) body.details = err.details;
    return Response.json({ error: body }, { status: HTTP_STATUS[err.code] });
  }
  console.error("[api] unhandled error", err);
  return Response.json({ error: { code: "internal", message: "Something went wrong." } }, { status: 500 });
}

/* ───── response and request helpers ───── */

export const ok = (data: unknown) => Response.json({ data });
export const created = (data: unknown) => Response.json({ data }, { status: 201 });
export const noContent = () => new Response(null, { status: 204 });

/**
 * The origin for links the portal hands out (Stripe's return URLs, calendar
 * feeds). AUTH_URL when it's set, because under `wrangler dev` the request URL
 * carries the deployed route's hostname, not localhost.
 */
export function publicOrigin(request: Request): string {
  try {
    if (process.env.AUTH_URL) return new URL(process.env.AUTH_URL).origin;
  } catch {
    // a malformed AUTH_URL falls back to the request's own origin
  }
  return new URL(request.url).origin;
}

/** Read a JSON body, or throw BAD_REQUEST. */
export async function readJson(request: Request): Promise<unknown> {
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json")) {
    throw new ServiceError("BAD_REQUEST", "Send a JSON body with Content-Type: application/json.");
  }
  try {
    return await request.json();
  } catch {
    throw new ServiceError("BAD_REQUEST", "The request body isn't valid JSON.");
  }
}

/** Query-string numbers arrive as text; turn "25" into 25 and leave junk for the schema to reject. */
export function queryNumber(url: URL, name: string): number | string | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null) return undefined;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}
