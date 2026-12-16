import { describe, expect, it } from "vitest";
import { EVENT_LABEL_BY_KEY } from "@/app/(app)/planning/_constants";
import { prisma } from "@/lib/db";
import { postMessage } from "@/lib/services/messages";
import { search, splitSnippet, toFtsQuery, type SearchResult } from "@/lib/services/search";
import { seedWorld, setupTestDb } from "../db";

setupTestDb();

const text = (segments: { text: string }[]) => segments.map((s) => s.text).join("");
const indexRows = () =>
  prisma.$queryRawUnsafe<{ kind: string; refId: string; title: string; body: string }[]>(
    `SELECT kind, refId, title, body FROM "SearchIndex" ORDER BY rowid`,
  );

describe("query building (pure)", () => {
  it("turns each word into a quoted prefix term", () => {
    expect(toFtsQuery("photog")).toBe('"photog"*');
    expect(toFtsQuery("  First   dance! ")).toBe('"first"* "dance"*');
    expect(toFtsQuery("—")).toBeNull();
  });

  it("neutralizes FTS5 syntax so input can't change the query", () => {
    expect(toFtsQuery('title:x OR NEAR("a" b)')).toBe('"title"* "x"* "or"* "near"* "a"* "b"*');
  });

  it("splits highlighted snippets into segments", () => {
    expect(splitSnippet("Northlight \u0002Photo\u0003 Co.")).toEqual([
      { text: "Northlight ", match: false },
      { text: "Photo", match: true },
      { text: " Co.", match: false },
    ]);
  });
});

describe("the index stays in sync (triggers)", () => {
  it("indexes events, and re-indexes on update and delete", async () => {
    const { project } = await seedWorld();
    const e = await prisma.eventAnnouncement.create({
      data: { projectId: project.id, eventKey: "FIRST_DANCE", songName: "At Last", songArtist: "Etta James" },
    });
    expect(await indexRows()).toEqual([
      expect.objectContaining({ kind: "event", refId: e.id, title: "Bride and Groom First Dance" }),
    ]);
    await prisma.eventAnnouncement.update({ where: { id: e.id }, data: { customTitle: "Our Song", songName: "Crazy Love" } });
    const [row] = await indexRows();
    expect(row.title).toBe("Our Song");
    expect(row.body).toContain("Crazy Love");
    await prisma.eventAnnouncement.delete({ where: { id: e.id } });
    expect(await indexRows()).toEqual([]);
  });

  it("uses the same event labels as the planning sheet", async () => {
    const { project } = await seedWorld();
    for (const key of Object.keys(EVENT_LABEL_BY_KEY)) {
      await prisma.eventAnnouncement.create({ data: { projectId: project.id, eventKey: key } });
    }
    const titles = (await indexRows()).map((r) => r.title).sort();
    expect(titles).toEqual(Object.values(EVENT_LABEL_BY_KEY).sort());
  });

  it("indexes itinerary slots only once they have an event", async () => {
    const { project } = await seedWorld();
    const slot = await prisma.itineraryItem.create({ data: { projectId: project.id, time: "6:00 PM" } });
    expect(await indexRows()).toEqual([]);
    await prisma.itineraryItem.update({ where: { id: slot.id }, data: { event: "Grand entrance" } });
    expect((await indexRows()).map((r) => r.title)).toEqual(["Grand entrance"]);
  });

  it("indexes one row per vendor role that's filled in", async () => {
    const { project } = await seedWorld();
    const d = await prisma.weddingDetails.create({
      data: { projectId: project.id, photographerName: "Northlight Photo Co.", receptionVenueName: "Lakeview Barn" },
    });
    expect((await indexRows()).map((r) => r.title).sort()).toEqual(["Photographer", "Reception venue"]);
    await prisma.weddingDetails.update({ where: { id: d.id }, data: { photographerName: null, videographerName: "Reel Films" } });
    expect((await indexRows()).map((r) => r.title).sort()).toEqual(["Reception venue", "Videographer"]);
  });

  it("drops a project's entries when the project is deleted (cascade)", async () => {
    const { couple, project } = await seedWorld();
    await postMessage(couple.actor, project.id, { body: "See you at the barn" });
    await prisma.playlistSong.create({ data: { projectId: project.id, listType: "RECEPTION_PLAYLIST", songName: "September" } });
    expect(await indexRows()).toHaveLength(2);
    await prisma.project.delete({ where: { id: project.id } });
    expect(await indexRows()).toEqual([]);
  });
});

async function searchWorld() {
  const w = await seedWorld();
  await prisma.weddingDetails.create({
    data: { projectId: w.project.id, photographerName: "Northlight Photo Co.", photographerEmail: "hello@northlight.example" },
  });
  await prisma.weddingDetails.create({ data: { projectId: w.otherProject.id, photographerName: "Golden Hour Photography" } });
  await prisma.playlistSong.create({
    data: { projectId: w.project.id, listType: "RECEPTION_PLAYLIST", songName: "September", songArtist: "Earth, Wind & Fire" },
  });
  await prisma.playlistSong.create({ data: { projectId: w.otherProject.id, listType: "RECEPTION_PLAYLIST", songName: "September" } });
  await postMessage(w.couple.actor, w.project.id, { body: "Can the photographer arrive by 2?" });
  return w;
}

const kinds = (rs: SearchResult[]) => rs.map((r) => `${r.kind}:${r.projectId}`);

describe("search", () => {
  it("finds a word from its prefix: 'photog' finds the photographer", async () => {
    const { couple, project } = await searchWorld();
    const results = await search(couple.actor, { q: "photog" });
    expect(results.map((r) => r.kind).sort()).toEqual(["message", "vendor"]);
    const vendor = results.find((r) => r.kind === "vendor")!;
    expect(text(vendor.title)).toBe("Photographer");
    expect(vendor.title.find((s) => s.match)?.text).toBe("Photographer");
    expect(text(vendor.snippet)).toContain("Northlight Photo Co.");
    expect(vendor.href).toBe("/client-portal/planning/general");
    expect(vendor.projectId).toBe(project.id);
  });

  it("never returns another couple's data", async () => {
    const { couple, other, project, otherProject } = await searchWorld();
    for (const q of ["photog", "september", "golden hour", "north"]) {
      for (const r of await search(couple.actor, { q })) expect(r.projectId, q).toBe(project.id);
      for (const r of await search(other.actor, { q })) expect(r.projectId, q).toBe(otherProject.id);
    }
    expect(await search(couple.actor, { q: "golden" })).toEqual([]);
  });

  it("admins search every project, with admin links", async () => {
    const { admin, project, otherProject } = await searchWorld();
    const results = await search(admin.actor, { q: "september" });
    expect(kinds(results).sort()).toEqual([`song:${otherProject.id}`, `song:${project.id}`].sort());
    expect(results[0].href).toMatch(/\/client-portal\/planning\/events\?project=/);
  });

  it("requires every word to match, and ranks title matches first", async () => {
    const { couple } = await searchWorld();
    expect(await search(couple.actor, { q: "earth wind" })).toHaveLength(1);
    expect(await search(couple.actor, { q: "earth mars" })).toHaveLength(0);
    const ranked = await search(couple.actor, { q: "photographer" });
    expect(ranked[0].kind).toBe("vendor"); // title "Photographer" beats a mention in a message body
  });

  it("drops a couple's results when their wedding is archived", async () => {
    const { couple, project } = await searchWorld();
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    expect(await search(couple.actor, { q: "photog" })).toEqual([]);
  });

  it("rejects a query that's too short", async () => {
    const { couple } = await searchWorld();
    await expect(search(couple.actor, { q: "p" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(search(couple.actor, {})).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("answers well under 200 ms on demo-sized data", async () => {
    const { admin, project } = await searchWorld();
    await prisma.playlistSong.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        projectId: project.id,
        listType: "RECEPTION_PLAYLIST",
        songName: `Song number ${i}`,
        songArtist: `Artist ${i % 40}`,
      })),
    });
    const started = performance.now();
    const results = await search(admin.actor, { q: "artist 7" });
    const ms = performance.now() - started;
    expect(results.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(200);
  });
});
