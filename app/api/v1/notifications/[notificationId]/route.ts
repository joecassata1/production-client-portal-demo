import { ok, readJson, route } from "@/lib/api/route";
import { setNotificationRead } from "@/lib/services/notifications";

/** PATCH /api/v1/notifications/:notificationId { read: boolean } (your own only) */
export const PATCH = route<{ notificationId: string }>(async ({ actor, params, request }) =>
  ok(await setNotificationRead(actor, params.notificationId, await readJson(request))),
);
