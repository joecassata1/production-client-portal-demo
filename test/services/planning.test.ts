import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CrewActor } from "@/lib/services/actor";
import { getRunOfShow } from "@/lib/services/crew";
import * as planning from "@/lib/services/planning";
import { MISSING_ID, seedWorld, setupTestDb } from "../db";

setupTestDb();

describe("reading the sheet", () => {
  it("returns every tab, adding the spreadsheet's starting rows once", async () => {
    const { couple, project } = await seedWorld();
    const sheet = await planning.getPlanningSheet(couple.actor, project.id);
    expect(sheet.details).toMatchObject({ projectId: project.id, brideFirstName: null });
    expect(sheet.announcements.map((a) => a.eventKey)).toEqual(["FIRST_DANCE", "MOTHER_SON", "FATHER_DAUGHTER", "CAKE", "BOUQUET", "GARTER"]);
    expect(sheet.ceremonyMusic.map((c) => c.segment)).toEqual(["PRE_CEREMONY", "PROCESSIONAL", "BRIDAL_ENTRY", "RECESSIONAL"]);
    expect(sheet.lineDances).toHaveLength(14);
    expect(sheet.lineDances.every((d) => d.isDefault && !d.wanted)).toBe(true);
    expect(sheet.itinerary.map((i) => i.time).slice(0, 2)).toEqual(["9:00 AM", "9:30 AM"]);
    expect(sheet.itinerary.at(-1)?.time).toBe("12:00 AM");
    expect(sheet.weddingParty).toEqual([]);
    expect(sheet.playlistSongs).toEqual([]);

    const again = await planning.getPlanningSheet(couple.actor, project.id);
    expect(again.announcements).toHaveLength(6);
    expect(again.itinerary).toHaveLength(sheet.itinerary.length);
    expect(await prisma.weddingDetails.count({ where: { projectId: project.id } })).toBe(1);
  });

  it("couples read and edit their own active wedding; admins any, archived included", async () => {
    const { admin, couple, other, project } = await seedWorld();
    await expect(planning.getPlanningSheet(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.updatePlanningDetails(other.actor, project.id, { brideFirstName: "Mallory" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.getPlanningSheet(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });

    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    await expect(planning.getPlanningSheet(couple.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await planning.updatePlanningDetails(admin.actor, project.id, { generalNotes: "Archived, kept for reference" });
    expect((await planning.getPlanningSheet(admin.actor, project.id)).details.generalNotes).toBe("Archived, kept for reference");
  });

  it("crew links read the run-of-show, never the sheet itself", async () => {
    const { project } = await seedWorld();
    const crew: CrewActor = { kind: "crew", projectId: project.id, tokenId: "crewlink0000000000001" };
    await expect(planning.getPlanningSheet(crew, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.updatePlanningDetails(crew, project.id, { djArrival: "1:00 PM" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("the single answers (details)", () => {
  it("an update changes only the fields it names; null clears one", async () => {
    const { couple, project } = await seedWorld();
    await planning.updatePlanningDetails(couple.actor, project.id, {
      brideFirstName: "  Riley ",
      guestCount: 140,
      weddingDate: "2026-12-10",
      linenColor: "WHITE",
      takeAudienceRequests: true,
    });
    const d = await planning.updatePlanningDetails(couple.actor, project.id, { cocktailGenre: "Jazz", takeAudienceRequests: null });
    expect(d).toMatchObject({ brideFirstName: "Riley", guestCount: 140, linenColor: "WHITE", cocktailGenre: "Jazz", takeAudienceRequests: null });
    expect(d.weddingDate?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(d).not.toHaveProperty("id");
  });

  it("rejects values the sheet can't hold, and fields it doesn't have", async () => {
    const { couple, project } = await seedWorld();
    for (const bad of [{ weddingDate: "next June" }, { linenColor: "PINK" }, { guestCount: -1 }, { announceLastCall: "yes" }, { projectId: "x" }]) {
      await expect(planning.updatePlanningDetails(couple.actor, project.id, bad), JSON.stringify(bad)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    await expect(planning.updatePlanningDetails(couple.actor, project.id, { generalNotes: "x".repeat(4001) })).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringMatching(/^generalNotes: /),
    });
  });

  it("keeps shuttle times only while shuttle announcements are on", async () => {
    const { couple, project } = await seedWorld();
    const on = await planning.updatePlanningDetails(couple.actor, project.id, { announceShuttle: true, shuttleTimes: "11 PM and midnight" });
    expect(on.shuttleTimes).toBe("11 PM and midnight");
    const unrelated = await planning.updatePlanningDetails(couple.actor, project.id, { miscDetails: "Sparklers" });
    expect(unrelated.shuttleTimes).toBe("11 PM and midnight");
    const off = await planning.updatePlanningDetails(couple.actor, project.id, { announceShuttle: false });
    expect(off.shuttleTimes).toBeNull();
    const ignored = await planning.updatePlanningDetails(couple.actor, project.id, { shuttleTimes: "1 AM" });
    expect(ignored.shuttleTimes).toBeNull();
  });
});

describe("the lists", () => {
  it("wedding party: needs a name to add; edits, reorders, and removes", async () => {
    const { couple, project } = await seedWorld();
    await expect(planning.addPartyMember(couple.actor, project.id, { title: "Ring Bearer" })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "bridesmaidName: Add a bridesmaid or groomsman name",
    });
    const a = await planning.addPartyMember(couple.actor, project.id, { bridesmaidName: "Jordan Lee", groomsmanName: "" });
    const b = await planning.addPartyMember(couple.actor, project.id, { groomsmanName: "Chris Patel" });
    expect(a).toMatchObject({ bridesmaidName: "Jordan Lee", groomsmanName: null });

    const edited = await planning.updatePartyMember(couple.actor, a.id, { title: "Maid of Honor" });
    expect(edited).toMatchObject({ bridesmaidName: "Jordan Lee", title: "Maid of Honor" });

    expect((await planning.movePartyMember(couple.actor, a.id, { direction: "up" })).map((m) => m.id)).toEqual([a.id, b.id]);
    expect((await planning.movePartyMember(couple.actor, a.id, { direction: "down" })).map((m) => m.id)).toEqual([b.id, a.id]);
    await expect(planning.movePartyMember(couple.actor, a.id, { direction: "sideways" })).rejects.toMatchObject({ code: "VALIDATION" });

    await planning.deletePartyMember(couple.actor, b.id);
    expect((await planning.getPlanningSheet(couple.actor, project.id)).weddingParty.map((m) => m.id)).toEqual([a.id]);
  });

  it("moments and ceremony music: defaults keep their names and can't be deleted; custom ones can", async () => {
    const { couple, project } = await seedWorld();
    const sheet = await planning.getPlanningSheet(couple.actor, project.id);
    const firstDance = sheet.announcements[0];
    const prelude = sheet.ceremonyMusic[0];

    expect(await planning.updateAnnouncement(couple.actor, firstDance.id, { songName: "At Last", songArtist: "Etta James" })).toMatchObject({
      eventKey: "FIRST_DANCE",
      songName: "At Last",
    });
    await expect(planning.updateAnnouncement(couple.actor, firstDance.id, { customTitle: "Our dance" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(planning.deleteAnnouncement(couple.actor, firstDance.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(planning.addAnnouncement(couple.actor, project.id, { customTitle: " " })).rejects.toMatchObject({ code: "VALIDATION" });
    const entrance = await planning.addAnnouncement(couple.actor, project.id, { customTitle: "Grand Entrance", songName: "Crazy in Love" });
    expect(await planning.updateAnnouncement(couple.actor, entrance.id, { customTitle: "Grand entrance" })).toMatchObject({ customTitle: "Grand entrance", songName: "Crazy in Love" });
    await planning.deleteAnnouncement(couple.actor, entrance.id);

    await expect(planning.updateCeremonyMusic(couple.actor, prelude.id, { customLabel: "Prelude" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(planning.deleteCeremonyMusic(couple.actor, prelude.id)).rejects.toMatchObject({ code: "CONFLICT" });
    const unity = await planning.addCeremonyMusic(couple.actor, project.id, { customLabel: "Unity candle", songName: "Canon in D" });
    expect(unity.segment).toBe("CUSTOM");
    await planning.deleteCeremonyMusic(couple.actor, unity.id);
    expect((await planning.getPlanningSheet(couple.actor, project.id)).ceremonyMusic).toHaveLength(4);
  });

  it("playlists: a song goes in the list named, and needs a name", async () => {
    const { couple, project } = await seedWorld();
    const song = await planning.addPlaylistSong(couple.actor, project.id, { listType: "DO_NOT_PLAY", songName: "Chicken Dance" });
    await expect(planning.addPlaylistSong(couple.actor, project.id, { listType: "MAYBE", songName: "x" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(planning.updatePlaylistSong(couple.actor, song.id, { songName: null })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await planning.updatePlaylistSong(couple.actor, song.id, { notes: "Grandma asked" })).toMatchObject({ songName: "Chicken Dance", notes: "Grandma asked" });

    // The run-of-show reads the same rows the sheet saves.
    const show = await getRunOfShow(couple.actor, project.id);
    expect(show.music.doNotPlay).toEqual([{ title: "Chicken Dance", artist: null, notes: "Grandma asked" }]);

    await planning.deletePlaylistSong(couple.actor, song.id);
    expect((await planning.getPlanningSheet(couple.actor, project.id)).playlistSongs).toEqual([]);
  });

  it("line dances: turn on and off; only added ones can be deleted", async () => {
    const { couple, project } = await seedWorld();
    const [cupid] = (await planning.getPlanningSheet(couple.actor, project.id)).lineDances;
    expect(await planning.updateLineDance(couple.actor, cupid.id, { wanted: true })).toMatchObject({ name: "Cupid Shuffle", wanted: true });
    await expect(planning.updateLineDance(couple.actor, cupid.id, { name: "Cupid" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(planning.deleteLineDance(couple.actor, cupid.id)).rejects.toMatchObject({ code: "CONFLICT" });
    const added = await planning.addLineDance(couple.actor, project.id, { name: "Git Up" });
    expect(added).toMatchObject({ wanted: true, isDefault: false });
    await planning.deleteLineDance(couple.actor, added.id);
  });

  it("itinerary: adding needs a time; blanking a slot's time saves it empty", async () => {
    const { couple, project } = await seedWorld();
    await expect(planning.addItineraryItem(couple.actor, project.id, { event: "Toasts" })).rejects.toMatchObject({ code: "VALIDATION" });
    const slot = await planning.addItineraryItem(couple.actor, project.id, { time: "1:15 AM", event: "Sparkler exit" });
    expect(await planning.updateItineraryItem(couple.actor, slot.id, { time: null })).toMatchObject({ time: "", event: "Sparkler exit" });
    expect(await planning.updateItineraryItem(couple.actor, slot.id, { notes: "Outside" })).toMatchObject({ time: "", event: "Sparkler exit", notes: "Outside" });
    await planning.deleteItineraryItem(couple.actor, slot.id);
  });

  it("a row in another couple's wedding is 403; a missing row is 404", async () => {
    const { couple, other, project } = await seedWorld();
    const member = await planning.addPartyMember(couple.actor, project.id, { bridesmaidName: "Jordan" });
    const song = await planning.addPlaylistSong(couple.actor, project.id, { listType: "RECEPTION_PLAYLIST", songName: "September" });
    await expect(planning.addPartyMember(other.actor, project.id, { bridesmaidName: "Mallory" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.updatePartyMember(other.actor, member.id, { bridesmaidName: "Mallory" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.movePartyMember(other.actor, member.id, { direction: "down" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.deletePlaylistSong(other.actor, song.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(planning.updatePlaylistSong(couple.actor, MISSING_ID, { notes: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(planning.deleteItineraryItem(couple.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await prisma.weddingPartyMember.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ bridesmaidName: "Jordan" });
  });
});
