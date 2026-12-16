import { queryNumber, route } from "@/lib/api/route";
import { search } from "@/lib/services/search";

/**
 * GET /api/v1/search?q=photog&limit=20: instant search across events,
 * itinerary, playlist songs, messages, and vendors, limited to what the
 * caller can see. Server-Timing reports how long the query took.
 */
export const GET = route(async ({ actor, url }) => {
  const started = performance.now();
  const results = await search(actor, {
    q: url.searchParams.get("q") ?? undefined,
    limit: queryNumber(url, "limit"),
  });
  const ms = (performance.now() - started).toFixed(1);
  return Response.json({ data: results }, { headers: { "Server-Timing": `search;dur=${ms}` } });
});
