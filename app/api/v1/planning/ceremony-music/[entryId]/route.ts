import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteCeremonyMusic, updateCeremonyMusic } from "@/lib/services/planning";

type P = { entryId: string };

/** PATCH /api/v1/planning/ceremony-music/:entryId (song, artist, notes; the label of a custom segment; only custom segments can be deleted) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateCeremonyMusic(actor, params.entryId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteCeremonyMusic(actor, params.entryId);
  return noContent();
});
