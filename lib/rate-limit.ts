import "server-only";

import { prisma } from "@/lib/db";

/**
 * Fixed-window rate limiting, counted in D1.
 *
 * The earlier limiter kept counters in memory, but on Workers every isolate
 * has its own memory and isolates come and go, so limits were per-isolate
 * and forgot themselves. A D1 row is shared by every isolate everywhere.
 *
 * One atomic statement per check: insert the key's counter, or bump it if
 * it's in the same window, or restart it if the window has rolled over.
 * Cost: one D1 row written per check (the Free plan allows 100,000 a day
 * and fails, never bills, past that).
 */

export type RateLimitResult = {
  ok: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets (for the Retry-After header). */
  retryAfterSec: number;
};

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSec: number,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const nowSec = Math.floor(now / 1000);
  const windowStart = nowSec - (nowSec % windowSec);
  const rows = await prisma.$queryRaw<{ count: number | bigint }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count") VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" = excluded."windowStart"
                     THEN "RateLimit"."count" + 1 ELSE 1 END,
      "windowStart" = excluded."windowStart"
    WHERE NOT ("RateLimit"."windowStart" = excluded."windowStart" AND "RateLimit"."count" > ${limit})
    RETURNING "count"`;
  // No row back: the key is already over its limit this window, so nothing was written (a flood costs no D1 writes).
  const count = rows.length ? Number(rows[0].count) : limit + 1;
  return {
    ok: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSec: windowStart + windowSec - nowSec,
  };
}

/**
 * The caller's IP. On Cloudflare, CF-Connecting-IP is set by the edge and
 * can't be forged; X-Forwarded-For's first entry comes from the client and
 * can be. Local wrangler dev sets neither, so everything is "local".
 */
export function clientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip") || headers.get("x-real-ip") || "local";
}
