import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAdmin, assertProjectRead, found } from "@/lib/permissions";
import { CEREMONY_SEGMENT_LABEL, EVENT_LABEL_BY_KEY } from "@/app/(app)/planning/_constants";
import type { Actor, CrewActor } from "./actor";
import { parseInput } from "./errors";
import { requiredText } from "./fields";
import { hashToken, mintToken, tokenStatus } from "./tokens";

/**
 * Crew links and the run-of-show.
 *
 * A crew link is `rsr_` plus 32 random bytes. Like API tokens, only its
 * SHA-256 is stored and it's shown once. It acts as a CrewActor: it can read
 * its one project's run-of-show (and GET /api/v1/me), nothing else. Two
 * gates enforce that: route() refuses crew callers unless the route opts in
 * with allowCrew, and assertProjectRead() refuses them unless the service
 * opts in too and the project is theirs.
 *
 * The link's URL carries the token in the fragment (`/client-portal/crew#rsr_...`),
 * which browsers never send to the server, so it stays out of logs and
 * Referer headers. The crew page reads it and sends it as a Bearer token.
 */

export const CREW_PREFIX = "rsr_";
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS_WITHOUT_DATE = 30;
const DAYS_AFTER_EVENT = 2;
const LAST_USED_RESOLUTION_MS = 5 * 60 * 1000;

const linkSelect = {
  id: true,
  projectId: true,
  name: true,
  prefix: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

export const crewUrl = (origin: string, token: string) => `${origin}/client-portal/crew#${token}`;

const createSchema = z
  .object({
    name: requiredText(80, "Name"),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

/**
 * Default expiry: two days after the wedding, so the link works through the
 * night and load-out, then dies on its own. Without a future date, 30 days.
 */
function defaultExpiry(eventDate: Date | null, now: number): Date {
  if (eventDate && eventDate.getTime() > now && eventDate.getTime() - now < 365 * DAY_MS) {
    return new Date(eventDate.getTime() + DAYS_AFTER_EVENT * DAY_MS);
  }
  return new Date(now + DEFAULT_DAYS_WITHOUT_DATE * DAY_MS);
}

/** Admins only. The raw token (and the URL that holds it) is in the result and nowhere else, ever. */
export async function createCrewLink(actor: Actor, projectId: string, input: unknown, origin: string) {
  assertAdmin(actor);
  const d = parseInput(createSchema, input);
  const project = found(await prisma.project.findUnique({ where: { id: projectId }, select: { eventDate: true } }), "Project");
  const now = Date.now();
  const expiresAt = d.expiresInDays ? new Date(now + d.expiresInDays * DAY_MS) : defaultExpiry(project.eventDate, now);
  const { token, tokenHash } = await mintToken(CREW_PREFIX);
  const record = await prisma.crewLink.create({
    data: { projectId, name: d.name, tokenHash, prefix: token.slice(0, 8), expiresAt, createdById: actor.userId },
    select: linkSelect,
  });
  return { ...record, status: "active" as const, token, url: crewUrl(origin, token) };
}

/** A project's crew links, newest first, including revoked and expired ones. Admins only. */
export async function listCrewLinks(actor: Actor, projectId: string) {
  assertAdmin(actor);
  found(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }), "Project");
  const rows = await prisma.crewLink.findMany({ where: { projectId }, select: linkSelect, orderBy: { createdAt: "desc" } });
  const now = Date.now();
  return rows.map((l) => ({ ...l, status: tokenStatus(l, now) }));
}

/** Turn a crew link off. It stops working on the crew's next load. Revoking twice is fine. */
export async function revokeCrewLink(actor: Actor, id: string) {
  assertAdmin(actor);
  found(await prisma.crewLink.findUnique({ where: { id }, select: { id: true } }), "Crew link");
  const row = await prisma.crewLink.update({ where: { id }, data: { revokedAt: new Date() }, select: linkSelect });
  return { ...row, status: tokenStatus(row) };
}

/** Resolve a crew token to its CrewActor, or null if it's unknown, revoked, or expired. */
export async function verifyCrewToken(token: string): Promise<CrewActor | null> {
  if (!token.startsWith(CREW_PREFIX)) return null;
  const row = await prisma.crewLink.findUnique({
    where: { tokenHash: await hashToken(token) },
    select: { id: true, projectId: true, expiresAt: true, revokedAt: true, lastUsedAt: true },
  });
  const now = Date.now();
  if (!row || row.revokedAt || row.expiresAt.getTime() <= now) return null;
  if (!row.lastUsedAt || now - row.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
    await prisma.crewLink.update({ where: { id: row.id }, data: { lastUsedAt: new Date(now) } });
  }
  return { kind: "crew", projectId: row.projectId, tokenId: row.id };
}

const song = (name: string | null, artist: string | null) => (name ? { title: name, artist } : null);
const names = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ") || null;

/**
 * Everything the DJ and crew need on the night, in one read: the day's
 * timeline, the announced moments and their songs, ceremony music, the
 * wedding party introductions, what not to play, and who to call. Readable
 * by the project's admins and couple, and by its crew links.
 */
export async function getRunOfShow(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId, { allowCrew: true });
  const p = found(
    await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        title: true,
        eventDate: true,
        venueName: true,
        venueCity: true,
        guestCount: true,
        details: true,
        itineraryItems: { select: { time: true, event: true, notes: true }, orderBy: { sortOrder: "asc" } },
        announcements: { select: { eventKey: true, customTitle: true, peopleInvolved: true, songName: true, songArtist: true, notes: true }, orderBy: { sortOrder: "asc" } },
        ceremonyMusic: { select: { segment: true, customLabel: true, songName: true, songArtist: true, notes: true }, orderBy: { sortOrder: "asc" } },
        partyMembers: { select: { bridesmaidName: true, groomsmanName: true, title: true, songName: true, songArtist: true, notes: true }, orderBy: { sortOrder: "asc" } },
        playlistSongs: { where: { listType: "DO_NOT_PLAY" }, select: { songName: true, songArtist: true, notes: true }, orderBy: { sortOrder: "asc" } },
        lineDances: { where: { wanted: true }, select: { name: true }, orderBy: { sortOrder: "asc" } },
      },
    }),
    "Project",
  );
  const d = p.details;
  const date = p.eventDate ?? d?.weddingDate ?? null;
  const contact = (role: string, name: string | null | undefined, phone: string | null | undefined, email: string | null | undefined) =>
    name || phone || email ? { role, name: name ?? null, phone: phone ?? null, email: email ?? null } : null;

  return {
    project: { id: p.id, title: p.title, date: date ? date.toISOString().slice(0, 10) : null, guestCount: d?.guestCount ?? p.guestCount },
    venue: {
      reception: { name: d?.receptionVenueName ?? p.venueName, address: d?.receptionVenueAddress ?? p.venueCity },
      ceremony: d?.ceremonyVenueName || d?.ceremonyVenueAddress ? { name: d.ceremonyVenueName, address: d.ceremonyVenueAddress } : null,
    },
    arrival: { earliest: d?.earliestArrival ?? null, dj: d?.djArrival ?? null },
    timeline: p.itineraryItems.filter((i) => i.event?.trim()).map((i) => ({ time: i.time, event: i.event!, notes: i.notes })),
    moments: p.announcements.map((a) => ({
      label: a.eventKey === "CUSTOM" ? (a.customTitle ?? "Custom moment") : (EVENT_LABEL_BY_KEY[a.eventKey] ?? a.eventKey),
      people: a.peopleInvolved,
      song: song(a.songName, a.songArtist),
      notes: a.notes,
    })),
    ceremony: {
      music: p.ceremonyMusic
        .filter((c) => c.songName || c.notes)
        .map((c) => ({ label: c.segment === "CUSTOM" ? (c.customLabel ?? "Ceremony music") : (CEREMONY_SEGMENT_LABEL[c.segment] ?? c.segment), song: song(c.songName, c.songArtist), notes: c.notes })),
      wirelessMic: d?.ceremonyWirelessMic ?? null,
      outdoors: d?.ceremonyOutdoors ?? null,
      walkOutOrder: d?.ceremonyWalkOutOrder ?? null,
      notes: d?.ceremonyOtherDetails ?? null,
    },
    weddingParty: {
      announce: d?.announceWeddingParty ?? null,
      introductions: p.partyMembers.map((m) => ({
        names: [m.bridesmaidName, m.groomsmanName].filter(Boolean).join(" & ") || null,
        title: m.title,
        song: song(m.songName, m.songArtist),
        notes: m.notes,
      })),
    },
    music: {
      cocktailGenre: d?.cocktailGenre ?? null,
      receptionGenres: d?.receptionGenres ?? null,
      takeRequests: d?.takeAudienceRequests ?? null,
      doNotPlay: p.playlistSongs.map((s) => ({ title: s.songName, artist: s.songArtist, notes: s.notes })),
      lineDances: p.lineDances.map((l) => l.name),
    },
    announcements: {
      lastCall: d?.announceLastCall ?? null,
      shuttle: d?.announceShuttle ? (d.shuttleTimes ?? "Yes") : null,
      fromCouple: d?.coupleAnnouncement ?? null,
    },
    contacts: [
      contact("Couple", [names(d?.brideFirstName, d?.brideLastName), names(d?.groomFirstName, d?.groomLastName)].filter(Boolean).join(" & ") || null, d?.contactPhone, d?.contactEmail),
      contact("Venue manager", d?.venueManagerName, d?.venueManagerPhone, d?.venueManagerEmail),
      contact("Photographer", d?.photographerName, null, d?.photographerEmail),
      contact("Videographer", d?.videographerName, null, d?.videographerEmail),
    ].filter((c) => c !== null),
    notes: [d?.generalNotes, d?.miscDetails].filter(Boolean) as string[],
  };
}
