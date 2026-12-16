import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createCrewLink, getRunOfShow, listCrewLinks, revokeCrewLink } from "@/lib/services/crew";
import { api } from "../api/client";
import { seedWorld, setupTestDb } from "../db";

setupTestDb();

const ORIGIN = "http://localhost:8788";
const DAY = 24 * 60 * 60 * 1000;

async function world() {
  const w = await seedWorld();
  const eventDate = new Date(Date.now() + 40 * DAY);
  await prisma.project.update({ where: { id: w.project.id }, data: { eventDate, venueName: "Lakeview Barn", venueCity: "Harbor Falls, NY" } });
  await prisma.weddingDetails.create({
    data: {
      projectId: w.project.id,
      brideFirstName: "Riley", brideLastName: "Morgan", groomFirstName: "Sam", groomLastName: "Okafor",
      contactPhone: "(555) 010-0001", contactEmail: "riley@example.com",
      venueManagerName: "Dana Reyes", venueManagerPhone: "(555) 010-2231",
      photographerName: "Northlight Photo Co.", photographerEmail: "hello@northlight.example",
      djArrival: "2:30 PM", announceWeddingParty: true, ceremonyWirelessMic: true,
      generalNotes: "Rain plan: the barn loft.",
    },
  });
  await prisma.itineraryItem.createMany({
    data: [
      { projectId: w.project.id, time: "4:30 PM", event: "Ceremony", sortOrder: 0 },
      { projectId: w.project.id, time: "5:00 PM", event: "", sortOrder: 1 },
      { projectId: w.project.id, time: "6:00 PM", event: "Grand entrance", notes: "Party lines up by the bar", sortOrder: 2 },
    ],
  });
  await prisma.eventAnnouncement.createMany({
    data: [
      { projectId: w.project.id, eventKey: "CUSTOM", customTitle: "Grand Entrance", songName: "Crazy in Love", songArtist: "Beyoncé", sortOrder: 0 },
      { projectId: w.project.id, eventKey: "FIRST_DANCE", peopleInvolved: "Riley & Sam", songName: "At Last", songArtist: "Etta James", sortOrder: 1 },
    ],
  });
  await prisma.playlistSong.createMany({
    data: [
      { projectId: w.project.id, listType: "DO_NOT_PLAY", songName: "Chicken Dance", sortOrder: 0 },
      { projectId: w.project.id, listType: "RECEPTION_PLAYLIST", songName: "September", sortOrder: 0 },
    ],
  });
  return { ...w, eventDate };
}

describe("crew links (admin)", () => {
  it("shows the link once, stores only a hash, and expires two days after the wedding", async () => {
    const w = await world();
    const link = await createCrewLink(w.admin.actor, w.project.id, { name: "DJ: Marcus" }, ORIGIN);
    expect(link.token).toMatch(/^rsr_[A-Za-z0-9_-]{43}$/);
    expect(link.url).toBe(`${ORIGIN}/client-portal/crew#${link.token}`); // the token rides in the fragment, never sent to a server
    expect(link.expiresAt.getTime()).toBe(w.eventDate.getTime() + 2 * DAY);

    const row = await prisma.crewLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(link.token);
    const [listed] = await listCrewLinks(w.admin.actor, w.project.id);
    expect(listed).toMatchObject({ name: "DJ: Marcus", status: "active", prefix: link.token.slice(0, 8) });
    expect(listed).not.toHaveProperty("token");
    expect(listed).not.toHaveProperty("tokenHash");
  });

  it("defaults to 30 days without a wedding date, and takes a custom length", async () => {
    const w = await seedWorld();
    const before = Date.now();
    const plain = await createCrewLink(w.admin.actor, w.project.id, { name: "Lighting" }, ORIGIN);
    expect(plain.expiresAt.getTime() - before).toBeGreaterThanOrEqual(30 * DAY - 1000);
    expect(plain.expiresAt.getTime() - before).toBeLessThan(30 * DAY + 60_000);
    const short = await createCrewLink(w.admin.actor, w.project.id, { name: "Sub", expiresInDays: 1 }, ORIGIN);
    expect(short.expiresAt.getTime() - before).toBeLessThan(DAY + 60_000);
    await expect(createCrewLink(w.admin.actor, w.project.id, { name: "" }, ORIGIN)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(createCrewLink(w.admin.actor, w.project.id, { name: "x", expiresInDays: 400 }, ORIGIN)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("only admins manage them", async () => {
    const w = await world();
    await expect(createCrewLink(w.couple.actor, w.project.id, { name: "Our cousin" }, ORIGIN)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listCrewLinks(w.couple.actor, w.project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const link = await createCrewLink(w.admin.actor, w.project.id, { name: "DJ" }, ORIGIN);
    await expect(revokeCrewLink(w.couple.actor, link.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("a crew link, over the API", () => {
  it("reads its own run-of-show, and records when it was last used", async () => {
    const w = await world();
    const { token } = await createCrewLink(w.admin.actor, w.project.id, { name: "DJ" }, ORIGIN);

    const me = await api("GET", "/api/v1/me", { token });
    expect(me.body.data).toEqual({ kind: "crew", projectId: w.project.id });

    const r = await api("GET", `/api/v1/projects/${w.project.id}/run-of-show`, { token });
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.project).toMatchObject({ title: "Riley & Sam", date: w.eventDate.toISOString().slice(0, 10) });
    expect(d.timeline.map((t: { event: string }) => t.event)).toEqual(["Ceremony", "Grand entrance"]); // empty slots left out
    expect(d.moments.map((m: { label: string }) => m.label)).toEqual(["Grand Entrance", "Bride and Groom First Dance"]);
    expect(d.moments[1].song).toEqual({ title: "At Last", artist: "Etta James" });
    expect(d.music.doNotPlay).toEqual([{ title: "Chicken Dance", artist: null, notes: null }]);
    expect(d.contacts).toEqual([
      { role: "Couple", name: "Riley Morgan & Sam Okafor", phone: "(555) 010-0001", email: "riley@example.com" },
      { role: "Venue manager", name: "Dana Reyes", phone: "(555) 010-2231", email: null },
      { role: "Photographer", name: "Northlight Photo Co.", phone: null, email: "hello@northlight.example" },
    ]);
    expect(d.arrival.dj).toBe("2:30 PM");
    expect((await prisma.crewLink.findFirstOrThrow()).lastUsedAt).not.toBeNull();
  });

  it("can't read or change anything else", async () => {
    const w = await world();
    const { token } = await createCrewLink(w.admin.actor, w.project.id, { name: "DJ" }, ORIGIN);
    const p = w.project.id;
    const refused: [string, string, unknown?][] = [
      ["GET", "/api/v1/projects"],
      ["GET", `/api/v1/projects/${p}`],
      ["GET", `/api/v1/projects/${p}/messages`],
      ["POST", `/api/v1/projects/${p}/messages`, { body: "hi from the crew" }],
      ["GET", `/api/v1/projects/${p}/files`],
      ["GET", `/api/v1/projects/${p}/invoices`],
      ["GET", `/api/v1/projects/${p}/timeline`],
      ["GET", `/api/v1/projects/${p}/calendar-feed`],
      ["GET", `/api/v1/projects/${p}/crew-links`],
      ["GET", "/api/v1/search?q=dance"],
      ["GET", "/api/v1/notifications"],
      ["GET", "/api/v1/tokens"],
      ["POST", "/api/v1/tokens", { name: "escalate" }],
      ["GET", `/api/v1/projects/${w.otherProject.id}/run-of-show`],
    ];
    for (const [method, path, body] of refused) {
      const r = await api(method, path, { token, ...(body ? { body } : {}) });
      expect(r.status, `${method} ${path}`).toBe(403);
    }
    expect(await prisma.message.count()).toBe(0);
  });

  it("stops working the moment it's turned off, when it expires, or when the wedding is archived", async () => {
    const w = await world();
    const a = await createCrewLink(w.admin.actor, w.project.id, { name: "A" }, ORIGIN);
    const b = await createCrewLink(w.admin.actor, w.project.id, { name: "B" }, ORIGIN);
    const c = await createCrewLink(w.admin.actor, w.project.id, { name: "C" }, ORIGIN);
    const ros = (token: string) => api("GET", `/api/v1/projects/${w.project.id}/run-of-show`, { token });

    await api("DELETE", `/api/v1/crew-links/${a.id}`, { as: w.admin.actor });
    const revoked = await ros(a.token);
    expect(revoked.status).toBe(401);
    expect(revoked.body.error.message).toMatch(/crew link has expired or been turned off/);

    await prisma.crewLink.update({ where: { id: b.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await ros(b.token)).status).toBe(401);
    expect((await listCrewLinks(w.admin.actor, w.project.id)).map((l) => [l.name, l.status])).toEqual([["C", "active"], ["B", "expired"], ["A", "revoked"]]);

    await prisma.project.update({ where: { id: w.project.id }, data: { archivedAt: new Date() } });
    expect((await ros(c.token)).status).toBe(403);
    await prisma.project.delete({ where: { id: w.project.id } }); // links go with the wedding
    expect((await api("GET", "/api/v1/me", { token: c.token })).status).toBe(401);
  });
});

describe("the run-of-show for people on the wedding", () => {
  it("the couple and admins can read it too; another couple can't", async () => {
    const w = await world();
    expect((await getRunOfShow(w.couple.actor, w.project.id)).project.title).toBe("Riley & Sam");
    expect((await getRunOfShow(w.admin.actor, w.project.id)).timeline).toHaveLength(2);
    await expect(getRunOfShow(w.other.actor, w.project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("the crew page", () => {
  it("is built on the public API alone: no server-side data access, and every fetch is /client-portal/api/v1", () => {
    const dir = new URL("../../app/(crew)/", import.meta.url);
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(3);
    const calls: string[] = [];
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
      for (const i of imports) expect(["react", "next", "@/lib/ical", "@/lib/portal", "./CrewView"], `${f} imports ${i}`).toContain(i);
      for (const [, path] of src.matchAll(/api<[^>]*>\(\s*[`"]([^`"]+)/g)) calls.push(path);
      for (const [, path] of src.matchAll(/fetch\(\s*([^,)]+)/g)) expect(path.trim(), `${f}: every fetch goes through api()`).toBe("path");
      expect(src, f).not.toMatch(/\b(prisma|getCloudflareContext|auth\(\))/);
    }
    expect(calls).toEqual(["/client-portal/api/v1/me", "/client-portal/api/v1/projects/${me.body.data.projectId}/run-of-show"]);
  });
});
