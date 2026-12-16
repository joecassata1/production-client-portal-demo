import { COMPANY } from "@/lib/portal";
import "server-only";

import { prisma } from "@/lib/db";
import { buildCalendar, nextDay, parseClockTime, resolveTimelineMinutes, type IcsEvent } from "@/lib/ical";
import { assertProjectRead } from "@/lib/permissions";
import type { Actor } from "./actor";
import { randomToken } from "./tokens";

/**
 * A project's calendar feed: a secret URL that calendar apps
 * subscribe to. It carries the wedding day, the day's timeline, and the
 * milestones with due dates.
 *
 * Anyone who can see the project can see, reset, or turn off its link.
 * Resetting replaces the token, so every old copy of the URL stops working.
 * The token is stored as-is: it only reads this one project's schedule,
 * which lives in the same database anyway (API tokens, which act as a
 * person, are hashed).
 */

export const FEED_PREFIX = "rsc_";
const TOKEN_SHAPE = /^rsc_[A-Za-z0-9_-]{32}$/;
const DEFAULT_SLOT_MINUTES = 30;

function feedDto(feed: { token: string; createdAt: Date }, origin: string) {
  const url = `${origin}/client-portal/api/v1/calendar/${feed.token}.ics`;
  return { url, webcalUrl: url.replace(/^https?:/, "webcal:"), createdAt: feed.createdAt };
}

export async function getCalendarFeed(actor: Actor, projectId: string, origin: string) {
  await assertProjectRead(actor, projectId);
  const feed = await prisma.calendarFeed.findUnique({ where: { projectId } });
  return feed ? feedDto(feed, origin) : null;
}

/** Turn the feed on, or replace its link (the old one stops working). */
export async function resetCalendarFeed(actor: Actor, projectId: string, origin: string) {
  await assertProjectRead(actor, projectId);
  const token = randomToken(FEED_PREFIX, 24);
  const feed = await prisma.calendarFeed.upsert({
    where: { projectId },
    create: { projectId, token },
    update: { token, createdAt: new Date() },
  });
  return feedDto(feed, origin);
}

export async function turnOffCalendarFeed(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  await prisma.calendarFeed.deleteMany({ where: { projectId } });
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/** The .ics for a token, or null if the token is unknown or the wedding is archived. */
export async function calendarForToken(token: string): Promise<{ filename: string; body: string } | null> {
  if (!TOKEN_SHAPE.test(token)) return null;
  const feed = await prisma.calendarFeed.findUnique({
    where: { token },
    select: {
      project: {
        select: {
          id: true,
          title: true,
          eventDate: true,
          venueName: true,
          venueCity: true,
          archivedAt: true,
          itineraryItems: { select: { id: true, time: true, event: true, notes: true }, orderBy: { sortOrder: "asc" } },
          milestones: { select: { id: true, title: true, dueAt: true, done: true }, orderBy: { dueAt: "asc" } },
        },
      },
    },
  });
  const project = feed?.project;
  if (!project || project.archivedAt) return null;

  const uid = (kind: string, id: string) => `${kind}-${id}@portal.example.com`;
  const location = [project.venueName, project.venueCity].filter(Boolean).join(", ") || null;
  const events: IcsEvent[] = [];

  if (project.eventDate) {
    const day = dateOnly(project.eventDate);
    events.push({ uid: uid("wedding", project.id), summary: `${project.title}: wedding day`, location, date: day });

    // The day's timeline, where a slot has a clock time and an event.
    const slots = project.itineraryItems
      .map((item) => ({ item, at: parseClockTime(item.time) }))
      .filter((s): s is { item: (typeof project.itineraryItems)[number]; at: { hour: number; minute: number } } => !!s.at && !!s.item.event);
    const offsets = resolveTimelineMinutes(slots.map((s) => s.at));
    const toPoint = (totalMin: number) => {
      const next = totalMin >= 24 * 60;
      const m = next ? totalMin - 24 * 60 : totalMin;
      return { date: next ? nextDay(day) : day, hour: Math.floor(m / 60), minute: m % 60 };
    };
    slots.forEach(({ item }, i) => {
      const startMin = offsets[i]!;
      const nextMin = offsets[i + 1] ?? -1;
      const endMin = Math.min(nextMin > startMin ? nextMin : startMin + DEFAULT_SLOT_MINUTES, 47 * 60 + 59);
      events.push({
        uid: uid("itinerary", item.id),
        summary: item.event!,
        description: item.notes,
        location,
        start: toPoint(startMin),
        end: toPoint(endMin),
      });
    });
  }

  for (const m of project.milestones) {
    if (!m.dueAt) continue;
    events.push({
      uid: uid("milestone", m.id),
      summary: `${m.done ? "Done: " : ""}${m.title}`,
      description: `${project.title} · ${COMPANY}`,
      date: dateOnly(m.dueAt),
    });
  }

  const slug = project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "wedding";
  return { filename: `${slug}.ics`, body: buildCalendar(`${project.title} · ${COMPANY}`, events) };
}
