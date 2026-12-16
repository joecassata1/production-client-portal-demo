import { queryNumber, route } from "@/lib/api/route";
import { listNotifications } from "@/lib/services/notifications";

/** GET /api/v1/notifications (?unread=true, ?limit=): your notifications, newest first, plus your unread count. */
export const GET = route(async ({ actor, url }) => {
  const unread = url.searchParams.get("unread");
  const { items, unreadCount } = await listNotifications(actor, {
    ...(unread === null ? {} : { unread: unread === "true" ? true : unread === "false" ? false : unread }),
    limit: queryNumber(url, "limit"),
  });
  return Response.json({ data: items, meta: { unreadCount } });
});
