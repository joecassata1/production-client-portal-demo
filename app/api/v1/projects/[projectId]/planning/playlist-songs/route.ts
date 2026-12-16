import { created, readJson, route } from "@/lib/api/route";
import { addPlaylistSong } from "@/lib/services/planning";

/** POST /api/v1/projects/:projectId/planning/playlist-songs: add a song to one of the three playlists. */
export const POST = route<{ projectId: string }>(async ({ actor, params, request }) =>
  created(await addPlaylistSong(actor, params.projectId, await readJson(request))),
);
