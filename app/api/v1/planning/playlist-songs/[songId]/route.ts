import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deletePlaylistSong, updatePlaylistSong } from "@/lib/services/planning";

type P = { songId: string };

/** PATCH /api/v1/planning/playlist-songs/:songId (song, artist, notes) · DELETE */
export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updatePlaylistSong(actor, params.songId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deletePlaylistSong(actor, params.songId);
  return noContent();
});
