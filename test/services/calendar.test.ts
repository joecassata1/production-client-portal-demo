import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { buildCalendar, escapeText, foldLine, parseClockTime } from "@/lib/ical";
import { calendarForToken, getCalendarFeed, resetCalendarFeed, turnOffCalendarFeed } from "@/lib/services/calendar";
import { api } from "../api/client";
import { seedWorld, setupTestDb } from "../db";

setupTestDb();

const ORIGIN = "http://localhost:8788";
const tokenOf = (url: string) => /\/calendar\/(rsc_[^.]+)\.ics$/.exec(url)![1];

describe("iCalendar writing (pure)", () => {
  it("escapes text the way RFC 5545 asks", () => {
    expect(escapeText("Riley, Sam; and \\ friends\nLine 2")).toBe("Riley\\, Sam\\; and \\\\ friends\\nLine 2");
  });

  it("folds long lines at 75 octets without splitting a character", () => {
    const line = `SUMMARY:${"é".repeat(60)}`; // é is 2 bytes in UTF-8
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(" "))).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });

  it("reads clock times from the day's timeline", () => {
    expect(parseClockTime("4:30 PM")).toEqual({ hour: 16, minute: 30 });
    expect(parseClockTime("12:00 am")).toEqual({ hour: 0, minute: 0 });
    expect(parseClockTime("12 PM")).toEqual({ hour: 12, minute: 0 });
    expect(parseClockTime("10:45 p.m.")).toEqual({ hour: 22, minute: 45 });
    expect(parseClockTime("after dinner")).toBeNull();
    expect(parseClockTime("13:00 PM")).toBeNull();
  });

  it("writes a well-formed calendar", () => {
    const ics = buildCalendar("Test", [{ uid: "a@x", summary: "All day", date: "2026-12-10" }], new Date("2026-09-27T07:00:00Z"));
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/); // no bare newlines
    expect(ics).toContain("DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211");
    expect(ics).toContain("DTSTAMP:20260927T070000Z");
  });
});

describe("a project's feed", () => {
  async function world() {
    const w = await seedWorld();
    await prisma.project.update({ where: { id: w.project.id }, data: { eventDate: new Date("2026-12-10T12:00:00Z"), venueName: "Lakeview Barn", venueCity: "Harbor Falls, NY" } });
    await prisma.itineraryItem.createMany({
      data: [
        { projectId: w.project.id, time: "4:30 PM", event: "Ceremony", sortOrder: 0 },
        { projectId: w.project.id, time: "5:15 PM", event: "Cocktail hour, lawn games", notes: "Bring the, commas; and semicolons", sortOrder: 1 },
        { projectId: w.project.id, time: "late", event: "Sparkler exit", sortOrder: 2 },
        { projectId: w.project.id, time: "10:45 PM", event: "Last dance", sortOrder: 3 },
      ],
    });
    await prisma.milestone.create({ data: { projectId: w.project.id, title: "Deposit paid", dueAt: new Date("2026-10-01T00:00:00Z"), done: true } });
    await prisma.milestone.create({ data: { projectId: w.project.id, title: "No date yet" } });
    return w;
  }

  it("carries the wedding day, the timed timeline, and dated milestones", async () => {
    const w = await world();
    const feed = await resetCalendarFeed(w.couple.actor, w.project.id, ORIGIN);
    expect(feed.url).toMatch(/^http:\/\/localhost:8788\/client-portal\/api\/v1\/calendar\/rsc_[A-Za-z0-9_-]{32}\.ics$/);
    expect(feed.webcalUrl).toBe(feed.url.replace("http:", "webcal:"));

    const { body, filename } = (await calendarForToken(tokenOf(feed.url)))!;
    expect(filename).toBe("riley-sam.ics");
    const unfolded = body.replace(/\r\n /g, "");
    expect(unfolded).toContain("X-WR-CALNAME:Riley & Sam · Production Company");
    expect(unfolded).toContain("SUMMARY:Riley & Sam: wedding day");
    expect(unfolded).toContain("LOCATION:Lakeview Barn\\, Harbor Falls\\, NY");
    // Each slot ends when the next one starts; the last one gets 30 minutes.
    expect(unfolded).toMatch(/DTSTART:20261210T163000\r\nDTEND:20261210T171500\r\nSUMMARY:Ceremony/);
    expect(unfolded).toMatch(/DTSTART:20261210T171500\r\nDTEND:20261210T224500\r\nSUMMARY:Cocktail hour\\, lawn games\r\nDESCRIPTION:Bring the\\, commas\\; and semicolons/);
    expect(unfolded).toMatch(/DTSTART:20261210T224500\r\nDTEND:20261210T231500\r\nSUMMARY:Last dance/);
    expect(unfolded).not.toContain("Sparkler exit"); // "late" isn't a clock time
    expect(unfolded).toContain("SUMMARY:Done: Deposit paid");
    expect(unfolded).not.toContain("No date yet");
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    expect(unfolded.match(/END:VEVENT/g)).toHaveLength(5);
    for (const line of body.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("is served over HTTP as text/calendar, with or without .ics", async () => {
    const w = await world();
    const feed = await resetCalendarFeed(w.admin.actor, w.project.id, ORIGIN);
    const r = await api("GET", new URL(feed.url).pathname.slice("/client-portal".length));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(r.body).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect((await api("GET", `/api/v1/calendar/${tokenOf(feed.url)}`)).status).toBe(200);
  });

  it("resetting the link kills the old one; turning it off kills it too", async () => {
    const w = await world();
    const first = await resetCalendarFeed(w.couple.actor, w.project.id, ORIGIN);
    const second = await resetCalendarFeed(w.couple.actor, w.project.id, ORIGIN);
    expect(second.url).not.toBe(first.url);
    expect(await calendarForToken(tokenOf(first.url))).toBeNull();
    expect((await getCalendarFeed(w.couple.actor, w.project.id, ORIGIN))?.url).toBe(second.url);
    await turnOffCalendarFeed(w.couple.actor, w.project.id);
    expect(await calendarForToken(tokenOf(second.url))).toBeNull();
    expect(await getCalendarFeed(w.couple.actor, w.project.id, ORIGIN)).toBeNull();
    expect((await api("GET", `/api/v1/calendar/${tokenOf(second.url)}.ics`)).status).toBe(404);
  });

  it("only people on the wedding manage it; archiving stops the feed; junk tokens are 404", async () => {
    const w = await world();
    await expect(resetCalendarFeed(w.other.actor, w.project.id, ORIGIN)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const feed = await resetCalendarFeed(w.couple.actor, w.project.id, ORIGIN);
    await prisma.project.update({ where: { id: w.project.id }, data: { archivedAt: new Date() } });
    expect(await calendarForToken(tokenOf(feed.url))).toBeNull();
    expect((await api("GET", "/api/v1/calendar/rsc_not-a-real-token")).status).toBe(404);
    expect((await api("GET", "/api/v1/calendar/..%2F..%2Fetc")).status).toBe(404);
  });

  it("places a 12:00 AM reception end slot on the next day, not the morning of the wedding", async () => {
    const w = await world();
    await prisma.itineraryItem.create({
      data: { projectId: w.project.id, time: "12:00 AM", event: "Load out", sortOrder: 4 },
    });
    const feed = await resetCalendarFeed(w.couple.actor, w.project.id, ORIGIN);
    const { body } = (await calendarForToken(tokenOf(feed.url)))!;
    const unfolded = body.replace(/\r\n /g, "");
    expect(unfolded).toMatch(/DTSTART:20261210T224500\r\nDTEND:20261211T000000\r\nSUMMARY:Last dance/);
    expect(unfolded).toMatch(/DTSTART:20261211T000000\r\nDTEND:20261211T003000\r\nSUMMARY:Load out/);
  });
});
