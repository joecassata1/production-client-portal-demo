import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertProjectMember, assertProjectRead, found } from "@/lib/permissions";
import {
  DEFAULT_CEREMONY_SEGMENTS,
  DEFAULT_EVENT_ANNOUNCEMENTS,
  DEFAULT_ITINERARY_TIMES,
  DEFAULT_LINE_DANCES,
} from "@/app/(app)/planning/_constants";
import type { Actor } from "./actor";
import { conflict, parseInput } from "./errors";
import { optionalDate, optionalText, requiredText } from "./fields";

/**
 * The planning sheet: the six-tab wedding planner from the
 * company's spreadsheet. One details row per wedding holds the single answers (names,
 * venues, yes/no questions); six lists hold the repeating rows (wedding
 * party, announced moments, playlist songs, ceremony music, line dances,
 * itinerary).
 *
 * Who: admins edit any wedding, archived included; couples edit their own
 * while it's active; crew links can't (they read the run-of-show instead).
 * Reading and editing use the same check, because the couple fills the
 * sheet in and the admin reviews it.
 *
 * Every write takes one field or one row at a time, so the portal can
 * autosave as the couple types. That's also why free text here is only
 * capped, not format-checked: a half-typed email must not block the rest
 * of the form from saving.
 */

/* ───── what each row looks like to callers ───── */

const partySelect = {
  id: true,
  bridesmaidName: true,
  groomsmanName: true,
  title: true,
  songName: true,
  songArtist: true,
  notes: true,
} as const;

const announcementSelect = {
  id: true,
  eventKey: true,
  customTitle: true,
  peopleInvolved: true,
  songName: true,
  songArtist: true,
  notes: true,
} as const;

const songSelect = { id: true, listType: true, songName: true, songArtist: true, notes: true } as const;

const ceremonySelect = {
  id: true,
  segment: true,
  customLabel: true,
  songName: true,
  songArtist: true,
  notes: true,
} as const;

const lineDanceSelect = { id: true, name: true, wanted: true, isDefault: true } as const;

const itinerarySelect = { id: true, time: true, event: true, notes: true } as const;

/** New rows go to the bottom, 10 apart so a reorder never has to renumber the list. */
const nextSortOrder = (last: { sortOrder: number } | null) => (last?.sortOrder ?? 0) + 10;

/* ───── reading the sheet ───── */

/**
 * The details row, created empty the first time anyone opens the sheet.
 * A plain read after that: only a missing row is upserted, so later visits
 * write nothing.
 */
async function ensureDetails(projectId: string) {
  return (
    (await prisma.weddingDetails.findUnique({ where: { projectId }, omit: { id: true } })) ??
    (await prisma.weddingDetails.upsert({ where: { projectId }, create: { projectId }, update: {}, omit: { id: true } }))
  );
}

/**
 * The spreadsheet's starting rows (the six announced moments, four ceremony
 * segments, fourteen line dances, and half-hour itinerary slots), added
 * whenever a list is empty. Weddings created before a list existed get it on
 * their next visit. Moments, ceremony music, and line dances can't empty
 * (their defaults can't be deleted); an itinerary emptied on purpose comes
 * back, because "empty" is the only signal the seeding has. A
 * seededAt column would fix it; not worth a migration for the demo.
 */
async function ensureDefaults(projectId: string) {
  const [moments, ceremony, dances, slots] = await Promise.all([
    prisma.eventAnnouncement.count({ where: { projectId } }),
    prisma.ceremonyMusicEntry.count({ where: { projectId } }),
    prisma.lineDance.count({ where: { projectId } }),
    prisma.itineraryItem.count({ where: { projectId } }),
  ]);
  if (moments === 0) {
    await prisma.eventAnnouncement.createMany({
      data: DEFAULT_EVENT_ANNOUNCEMENTS.map((e, i) => ({ projectId, eventKey: e.eventKey, sortOrder: i * 10 })),
    });
  }
  if (ceremony === 0) {
    await prisma.ceremonyMusicEntry.createMany({
      data: DEFAULT_CEREMONY_SEGMENTS.map((s, i) => ({ projectId, segment: s.segment, sortOrder: i * 10 })),
    });
  }
  if (dances === 0) {
    await prisma.lineDance.createMany({
      data: DEFAULT_LINE_DANCES.map((name, i) => ({ projectId, name, wanted: false, isDefault: true, sortOrder: i * 10 })),
    });
  }
  if (slots === 0) {
    await prisma.itineraryItem.createMany({
      data: DEFAULT_ITINERARY_TIMES.map((time, i) => ({ projectId, time, sortOrder: i * 10 })),
    });
  }
}

/** The whole sheet in one read: every tab's data, each list in its display order. */
export async function getPlanningSheet(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  await ensureDefaults(projectId);
  const details = await ensureDetails(projectId);
  const where = { projectId };
  const order = { sortOrder: "asc" } as const;
  const [weddingParty, announcements, playlistSongs, ceremonyMusic, lineDances, itinerary] = await Promise.all([
    prisma.weddingPartyMember.findMany({ where, select: partySelect, orderBy: order }),
    prisma.eventAnnouncement.findMany({ where, select: announcementSelect, orderBy: order }),
    prisma.playlistSong.findMany({ where, select: songSelect, orderBy: [{ listType: "asc" }, order] }),
    prisma.ceremonyMusicEntry.findMany({ where, select: ceremonySelect, orderBy: order }),
    prisma.lineDance.findMany({ where, select: lineDanceSelect, orderBy: order }),
    prisma.itineraryItem.findMany({ where, select: itinerarySelect, orderBy: order }),
  ]);
  return { projectId, details, weddingParty, announcements, playlistSongs, ceremonyMusic, lineDances, itinerary };
}

export type PlanningSheet = Awaited<ReturnType<typeof getPlanningSheet>>;

/* ───── the details row (General, and each tab's questions) ───── */

const short = optionalText(500);
const long = optionalText(4000);
const yesNo = z.boolean().nullish();

const detailsSchema = z
  .object({
    // General
    weddingDate: optionalDate,
    contactPhone: short,
    contactEmail: short,
    brideFirstName: short,
    brideLastName: short,
    groomFirstName: short,
    groomLastName: short,
    receptionVenueName: short,
    receptionVenueAddress: short,
    ceremonyVenueName: short,
    ceremonyVenueAddress: short,
    venueManagerName: short,
    venueManagerPhone: short,
    venueManagerEmail: short,
    photographerName: short,
    photographerEmail: short,
    videographerName: short,
    videographerEmail: short,
    guestCount: z.number().int().min(0).max(10000).nullish(),
    earliestArrival: short,
    djArrival: short,
    linenColor: z.enum(["BLACK", "WHITE"]).nullish(),
    generalNotes: long,
    // Wedding party
    announceWeddingParty: yesNo,
    // Events & music
    takeAudienceRequests: yesNo,
    cocktailGenre: short,
    receptionGenres: short,
    announceLastCall: yesNo,
    announceShuttle: yesNo,
    shuttleTimes: short,
    coupleAnnouncement: long,
    miscDetails: long,
    // Ceremony
    ceremonyWalkOutOrder: long,
    ceremonyWirelessMic: yesNo,
    ceremonyOutdoors: yesNo,
    ceremonyOtherDetails: long,
  })
  .partial()
  .strict();

/**
 * Change any of the sheet's single answers. Fields left out stay as they
 * are; null clears one. Shuttle times are kept only while "announce shuttle
 * times" is yes, so turning it off clears them.
 */
export async function updatePlanningDetails(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(detailsSchema, input);
  const current = await ensureDetails(projectId);
  const shuttleOn = d.announceShuttle !== undefined ? d.announceShuttle : current.announceShuttle;
  const data = { ...d, ...(shuttleOn === true ? {} : { shuttleTimes: null }) };
  return prisma.weddingDetails.update({ where: { projectId }, data, omit: { id: true } });
}

/* ───── helpers for the lists ───── */

/** A list row by id, after checking the actor may edit its wedding: 404 if missing, 403 if not theirs. */
async function editable<T extends { projectId: string }>(actor: Actor, row: T | null, what: string): Promise<T> {
  const r = found(row, what);
  await assertProjectMember(actor, r.projectId);
  return r;
}

/* ───── wedding party ───── */

const partyFields = {
  bridesmaidName: optionalText(200),
  groomsmanName: optionalText(200),
  title: optionalText(100),
  songName: optionalText(200),
  songArtist: optionalText(200),
  notes: optionalText(1000),
};

const partyCreate = z
  .object(partyFields)
  .strict()
  .refine((m) => m.bridesmaidName || m.groomsmanName, {
    message: "Add a bridesmaid or groomsman name",
    path: ["bridesmaidName"],
  });
const partyUpdate = z.object(partyFields).partial().strict();

export async function addPartyMember(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(partyCreate, input);
  const last = await prisma.weddingPartyMember.findFirst({ where: { projectId }, orderBy: { sortOrder: "desc" } });
  return prisma.weddingPartyMember.create({
    data: { projectId, ...d, sortOrder: nextSortOrder(last) },
    select: partySelect,
  });
}

export async function updatePartyMember(actor: Actor, id: string, input: unknown) {
  await editable(actor, await prisma.weddingPartyMember.findUnique({ where: { id }, select: { projectId: true } }), "Wedding party member");
  const d = parseInput(partyUpdate, input);
  return prisma.weddingPartyMember.update({ where: { id }, data: d, select: partySelect });
}

export async function deletePartyMember(actor: Actor, id: string) {
  const row = await editable(actor, await prisma.weddingPartyMember.findUnique({ where: { id }, select: { projectId: true } }), "Wedding party member");
  await prisma.weddingPartyMember.delete({ where: { id } });
  return { id, projectId: row.projectId };
}

const moveSchema = z.object({ direction: z.enum(["up", "down"]) }).strict();

/**
 * Move one person up or down the introduction order by swapping places with
 * the row next to them. Moving past either end changes nothing. Returns the
 * list in its new order.
 */
export async function movePartyMember(actor: Actor, id: string, input: unknown) {
  const row = await editable(actor, await prisma.weddingPartyMember.findUnique({ where: { id }, select: { projectId: true } }), "Wedding party member");
  const { direction } = parseInput(moveSchema, input);
  const members = await prisma.weddingPartyMember.findMany({
    where: { projectId: row.projectId },
    select: { id: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  });
  const from = members.findIndex((m) => m.id === id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (to >= 0 && to < members.length) {
    const [a, b] = [members[from], members[to]];
    await prisma.$transaction([
      prisma.weddingPartyMember.update({ where: { id: a.id }, data: { sortOrder: b.sortOrder } }),
      prisma.weddingPartyMember.update({ where: { id: b.id }, data: { sortOrder: a.sortOrder } }),
    ]);
  }
  return prisma.weddingPartyMember.findMany({
    where: { projectId: row.projectId },
    select: partySelect,
    orderBy: { sortOrder: "asc" },
  });
}

/* ───── announced moments (first dance, cake cutting, and custom ones) ───── */

const momentFields = {
  peopleInvolved: optionalText(500),
  songName: optionalText(500),
  songArtist: optionalText(500),
  notes: optionalText(4000),
};
const announcementCreate = z.object({ customTitle: requiredText(200, "Title"), ...momentFields }).strict();
const announcementUpdate = z
  .object({ customTitle: optionalText(200), ...momentFields })
  .partial()
  .strict();

/** Add a custom moment (the six defaults are added for every wedding). */
export async function addAnnouncement(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(announcementCreate, input);
  const last = await prisma.eventAnnouncement.findFirst({ where: { projectId }, orderBy: { sortOrder: "desc" } });
  return prisma.eventAnnouncement.create({
    data: { projectId, eventKey: "CUSTOM", ...d, sortOrder: nextSortOrder(last) },
    select: announcementSelect,
  });
}

/** Fill in a moment. Only custom moments have a title to change; the defaults keep theirs. */
export async function updateAnnouncement(actor: Actor, id: string, input: unknown) {
  const row = await editable(
    actor,
    await prisma.eventAnnouncement.findUnique({ where: { id }, select: { projectId: true, eventKey: true } }),
    "Moment",
  );
  const d = parseInput(announcementUpdate, input);
  if (d.customTitle !== undefined && row.eventKey !== "CUSTOM") {
    throw conflict("This moment's title is fixed. Only custom moments can be renamed.");
  }
  return prisma.eventAnnouncement.update({ where: { id }, data: d, select: announcementSelect });
}

/** Delete a custom moment. The defaults can't be deleted; leave one blank to skip it. */
export async function deleteAnnouncement(actor: Actor, id: string) {
  const row = await editable(
    actor,
    await prisma.eventAnnouncement.findUnique({ where: { id }, select: { projectId: true, eventKey: true } }),
    "Moment",
  );
  if (row.eventKey !== "CUSTOM") throw conflict("This moment is on every wedding's list. Leave it blank to skip it.");
  await prisma.eventAnnouncement.delete({ where: { id } });
  return { id, projectId: row.projectId };
}

/* ───── playlists (cocktail and dinner, reception, do not play) ───── */

export const PLAYLIST_LISTS = ["COCKTAIL_DINNER", "RECEPTION_PLAYLIST", "DO_NOT_PLAY"] as const;

const songFields = { songName: requiredText(200, "Song name"), songArtist: optionalText(500), notes: optionalText(4000) };
const songCreate = z.object({ listType: z.enum(PLAYLIST_LISTS), ...songFields }).strict();
const songUpdate = z.object(songFields).partial().strict();

export async function addPlaylistSong(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(songCreate, input);
  const last = await prisma.playlistSong.findFirst({
    where: { projectId, listType: d.listType },
    orderBy: { sortOrder: "desc" },
  });
  return prisma.playlistSong.create({
    data: { projectId, ...d, sortOrder: nextSortOrder(last) },
    select: songSelect,
  });
}

export async function updatePlaylistSong(actor: Actor, id: string, input: unknown) {
  await editable(actor, await prisma.playlistSong.findUnique({ where: { id }, select: { projectId: true } }), "Song");
  const d = parseInput(songUpdate, input);
  return prisma.playlistSong.update({ where: { id }, data: d, select: songSelect });
}

export async function deletePlaylistSong(actor: Actor, id: string) {
  const row = await editable(actor, await prisma.playlistSong.findUnique({ where: { id }, select: { projectId: true } }), "Song");
  await prisma.playlistSong.delete({ where: { id } });
  return { id, projectId: row.projectId };
}

/* ───── ceremony music (pre-ceremony, processional, and so on) ───── */

const segmentFields = { songName: optionalText(500), songArtist: optionalText(500), notes: optionalText(4000) };
const ceremonyCreate = z.object({ customLabel: requiredText(200, "Label"), ...segmentFields }).strict();
const ceremonyUpdate = z
  .object({ customLabel: optionalText(200), ...segmentFields })
  .partial()
  .strict();

/** Add a custom ceremony segment (the four defaults are added for every wedding). */
export async function addCeremonyMusic(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(ceremonyCreate, input);
  const last = await prisma.ceremonyMusicEntry.findFirst({ where: { projectId }, orderBy: { sortOrder: "desc" } });
  return prisma.ceremonyMusicEntry.create({
    data: { projectId, segment: "CUSTOM", ...d, sortOrder: nextSortOrder(last) },
    select: ceremonySelect,
  });
}

/** Fill in a segment. Only custom segments have a label to change. */
export async function updateCeremonyMusic(actor: Actor, id: string, input: unknown) {
  const row = await editable(
    actor,
    await prisma.ceremonyMusicEntry.findUnique({ where: { id }, select: { projectId: true, segment: true } }),
    "Ceremony music",
  );
  const d = parseInput(ceremonyUpdate, input);
  if (d.customLabel !== undefined && row.segment !== "CUSTOM") {
    throw conflict("This segment's label is fixed. Only custom segments can be renamed.");
  }
  return prisma.ceremonyMusicEntry.update({ where: { id }, data: d, select: ceremonySelect });
}

/** Delete a custom segment. The defaults can't be deleted; leave one blank to skip it. */
export async function deleteCeremonyMusic(actor: Actor, id: string) {
  const row = await editable(
    actor,
    await prisma.ceremonyMusicEntry.findUnique({ where: { id }, select: { projectId: true, segment: true } }),
    "Ceremony music",
  );
  if (row.segment !== "CUSTOM") throw conflict("This segment is on every wedding's list. Leave it blank to skip it.");
  await prisma.ceremonyMusicEntry.delete({ where: { id } });
  return { id, projectId: row.projectId };
}

/* ───── line dances ───── */

const lineDanceCreate = z.object({ name: requiredText(200, "Name") }).strict();
const lineDanceUpdate = z.object({ wanted: z.boolean() }).strict();

/** Add a line dance the list is missing. It starts out wanted, since the couple just asked for it. */
export async function addLineDance(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(lineDanceCreate, input);
  const last = await prisma.lineDance.findFirst({ where: { projectId }, orderBy: { sortOrder: "desc" } });
  return prisma.lineDance.create({
    data: { projectId, name: d.name, wanted: true, isDefault: false, sortOrder: nextSortOrder(last) },
    select: lineDanceSelect,
  });
}

/** Turn a line dance on or off. */
export async function updateLineDance(actor: Actor, id: string, input: unknown) {
  await editable(actor, await prisma.lineDance.findUnique({ where: { id }, select: { projectId: true } }), "Line dance");
  const d = parseInput(lineDanceUpdate, input);
  return prisma.lineDance.update({ where: { id }, data: d, select: lineDanceSelect });
}

/** Delete a line dance the couple added. The defaults can only be turned off. */
export async function deleteLineDance(actor: Actor, id: string) {
  const row = await editable(
    actor,
    await prisma.lineDance.findUnique({ where: { id }, select: { projectId: true, isDefault: true } }),
    "Line dance",
  );
  if (row.isDefault) throw conflict("This line dance is on every wedding's list. Turn it off instead.");
  await prisma.lineDance.delete({ where: { id } });
  return { id, projectId: row.projectId };
}

/* ───── itinerary (the day, in time slots) ───── */

const itineraryCreate = z
  .object({ time: requiredText(40, "Time"), event: optionalText(500), notes: optionalText(1000) })
  .strict();
// A slot's time may be blanked while the couple retypes it; it saves as "".
const itineraryUpdate = z
  .object({ time: optionalText(40).transform((t) => (t === null ? "" : t)), event: optionalText(500), notes: optionalText(1000) })
  .partial()
  .strict();

export async function addItineraryItem(actor: Actor, projectId: string, input: unknown) {
  await assertProjectMember(actor, projectId);
  const d = parseInput(itineraryCreate, input);
  const last = await prisma.itineraryItem.findFirst({ where: { projectId }, orderBy: { sortOrder: "desc" } });
  return prisma.itineraryItem.create({
    data: { projectId, ...d, sortOrder: nextSortOrder(last) },
    select: itinerarySelect,
  });
}

export async function updateItineraryItem(actor: Actor, id: string, input: unknown) {
  await editable(actor, await prisma.itineraryItem.findUnique({ where: { id }, select: { projectId: true } }), "Itinerary slot");
  const d = parseInput(itineraryUpdate, input);
  return prisma.itineraryItem.update({ where: { id }, data: d, select: itinerarySelect });
}

export async function deleteItineraryItem(actor: Actor, id: string) {
  const row = await editable(actor, await prisma.itineraryItem.findUnique({ where: { id }, select: { projectId: true } }), "Itinerary slot");
  await prisma.itineraryItem.delete({ where: { id } });
  return { id, projectId: row.projectId };
}
