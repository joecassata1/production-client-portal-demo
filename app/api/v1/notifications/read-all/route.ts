import { ok, route } from "@/lib/api/route";
import { markAllNotificationsRead } from "@/lib/services/notifications";

/** POST /api/v1/notifications/read-all: mark every one of your notifications read. */
export const POST = route(async ({ actor }) => ok(await markAllNotificationsRead(actor)));
