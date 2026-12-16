"use server";

import * as planning from "@/lib/services/planning";
import type { ActionResult } from "@/lib/session";
import { formProjectId, planningAction, readForm } from "../_server";

/** Events & Music: thin wrappers over lib/services/planning.ts. */

export type EventsState = ActionResult;

const QUESTION_FIELDS = [
  "takeAudienceRequests",
  "cocktailGenre",
  "receptionGenres",
  "announceLastCall",
  "announceShuttle",
  "shuttleTimes",
  "coupleAnnouncement",
  "miscDetails",
] as const;
const MOMENT_FIELDS = ["customTitle", "peopleInvolved", "songName", "songArtist", "notes"] as const;
const SONG_FIELDS = ["songName", "songArtist", "notes"] as const;

/* ───── the DJ questions (on the details row) ───── */

export async function saveQuestions(_prev: EventsState, formData: FormData): Promise<EventsState> {
  return planningAction("events", (actor) =>
    planning.updatePlanningDetails(actor, formProjectId(formData), readForm(formData, QUESTION_FIELDS)),
  );
}

/* ───── announced moments ───── */

export async function updateAnnouncement(id: string, formData: FormData): Promise<EventsState> {
  return planningAction("events", (actor) => planning.updateAnnouncement(actor, id, readForm(formData, MOMENT_FIELDS)));
}

export async function addCustomAnnouncement(_prev: EventsState, formData: FormData): Promise<EventsState> {
  return planningAction("events", (actor) =>
    planning.addAnnouncement(actor, formProjectId(formData), readForm(formData, MOMENT_FIELDS)),
  );
}

export async function deleteAnnouncement(id: string): Promise<EventsState> {
  return planningAction("events", (actor) => planning.deleteAnnouncement(actor, id));
}

/* ───── playlists ───── */

export async function addPlaylistSong(_prev: EventsState, formData: FormData): Promise<EventsState> {
  return planningAction("events", (actor) =>
    planning.addPlaylistSong(actor, formProjectId(formData), readForm(formData, ["listType", ...SONG_FIELDS])),
  );
}

export async function updatePlaylistSong(id: string, formData: FormData): Promise<EventsState> {
  return planningAction("events", (actor) => planning.updatePlaylistSong(actor, id, readForm(formData, SONG_FIELDS)));
}

export async function deletePlaylistSong(id: string): Promise<EventsState> {
  return planningAction("events", (actor) => planning.deletePlaylistSong(actor, id));
}
