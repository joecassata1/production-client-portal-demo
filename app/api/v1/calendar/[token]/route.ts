import { errorResponse } from "@/lib/api/route";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { calendarForToken } from "@/lib/services/calendar";
import { notFound, ServiceError } from "@/lib/services/errors";

/**
 * GET /api/v1/calendar/:token(.ics): a project's schedule as an iCalendar
 * feed, for calendar apps to subscribe to. The secret token
 * in the URL is the only credential, since calendar apps can't sign in.
 */
export async function GET(request: Request, context: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    const limit = await consumeRateLimit(`calendar:ip:${clientIp(request.headers)}`, 60, 60);
    if (!limit.ok) {
      const response = errorResponse(new ServiceError("RATE_LIMITED", `Too many requests. Try again in ${limit.retryAfterSec} seconds.`));
      response.headers.set("Retry-After", String(limit.retryAfterSec));
      return response;
    }
    const { token } = await context.params;
    const feed = await calendarForToken(token.replace(/\.ics$/, ""));
    if (!feed) throw notFound("Calendar");
    return new Response(feed.body, {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `inline; filename="${feed.filename}"`,
        "cache-control": "private, max-age=300",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
