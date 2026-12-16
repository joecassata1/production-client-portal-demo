import { created, noContent, ok, publicOrigin, route } from "@/lib/api/route";
import { notFound } from "@/lib/services/errors";
import { getCalendarFeed, resetCalendarFeed, turnOffCalendarFeed } from "@/lib/services/calendar";

type P = { projectId: string };

/**
 * The project's calendar-subscription link (anyone who can see the project).
 * GET: the current link (404 if it's off) · POST: turn it on, or replace it · DELETE: turn it off
 */
export const GET = route<P>(async ({ actor, params, request }) => {
  const feed = await getCalendarFeed(actor, params.projectId, publicOrigin(request));
  if (!feed) throw notFound("Calendar feed");
  return ok(feed);
});

export const POST = route<P>(async ({ actor, params, request }) => created(await resetCalendarFeed(actor, params.projectId, publicOrigin(request))));

export const DELETE = route<P>(async ({ actor, params }) => {
  await turnOffCalendarFeed(actor, params.projectId);
  return noContent();
});
