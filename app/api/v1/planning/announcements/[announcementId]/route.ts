import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteAnnouncement, updateAnnouncement } from "@/lib/services/planning";

type P = { announcementId: string };

/** PATCH /api/v1/planning/announcements/:announcementId (people, song, notes; the title of a custom moment; only custom moments can be deleted) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateAnnouncement(actor, params.announcementId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteAnnouncement(actor, params.announcementId);
  return noContent();
});
