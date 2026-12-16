import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { UserActor } from "@/lib/services/actor";
import { resolvePlanningProject } from "@/app/(app)/planning/_server";
import { saveGeneralInfo } from "@/app/(app)/planning/general/actions";
import { addPlaylistSong } from "@/app/(app)/planning/events/actions";
import { MISSING_ID, seedWorld, setupTestDb } from "./db";

/**
 * The planning tabs' own glue (app/(app)/planning/_server.ts), on top
 * of the rules tested in test/services/planning.test.ts: which wedding a tab
 * page opens, and a real server action whose hidden `projectId` form field
 * points at someone else's wedding.
 */

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

setupTestDb();

// Use the real lib/session (runAsActor included), which test/setup.ts replaces for
// API tests, and sign in through the one thing it reads: Auth.js's auth().
vi.mock("@/lib/session", async (importOriginal) => importOriginal());
vi.mock("@/lib/auth", () => ({ auth: async () => (globalThis as { __TEST_AUTH__?: unknown }).__TEST_AUTH__ ?? null }));

const signIn = (actor: UserActor | null) => {
  (globalThis as { __TEST_AUTH__?: unknown }).__TEST_AUTH__ = actor ? { user: { id: actor.userId, role: actor.role } } : null;
};
const params = (project?: string) => Promise.resolve(project ? { project } : {});
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe("which wedding a planning tab opens", () => {
  it("couples get their own wedding, and only their own", async () => {
    const w = await seedWorld();
    signIn(w.couple.actor);
    expect(await resolvePlanningProject(params())).toMatchObject({ projectId: w.project.id });
    expect(await resolvePlanningProject(params(w.project.id))).toMatchObject({ projectId: w.project.id });
    expect(await resolvePlanningProject(params(w.otherProject.id))).toBeNull();
    await prisma.project.update({ where: { id: w.project.id }, data: { archivedAt: new Date() } });
    expect(await resolvePlanningProject(params())).toBeNull(); // archived weddings lock the couple out
  });

  it("admins must name a wedding that exists; nobody signed in gets nothing", async () => {
    const w = await seedWorld();
    signIn(w.admin.actor);
    expect(await resolvePlanningProject(params())).toBeNull();
    expect(await resolvePlanningProject(params(w.otherProject.id))).toMatchObject({ projectId: w.otherProject.id });
    expect(await resolvePlanningProject(params(MISSING_ID))).toBeNull();
    signIn(null);
    expect(await resolvePlanningProject(params(w.project.id))).toBeNull();
  });
});

describe("real save actions", () => {
  it("refuse a couple writing to another wedding through the hidden field, and save their own", async () => {
    const w = await seedWorld();
    signIn(w.couple.actor);
    const refused = await saveGeneralInfo({ ok: false }, form({ projectId: w.otherProject.id, brideFirstName: "Mallory" }));
    expect(refused).toMatchObject({ ok: false });
    expect(await prisma.weddingDetails.findUnique({ where: { projectId: w.otherProject.id } })).toBeNull();

    const saved = await saveGeneralInfo({ ok: false }, form({ projectId: w.project.id, brideFirstName: "Riley", guestCount: "140", $ACTION_KEY: "k0" }));
    expect(saved).toEqual({ ok: true });
    expect(await prisma.weddingDetails.findUniqueOrThrow({ where: { projectId: w.project.id } })).toMatchObject({
      brideFirstName: "Riley",
      guestCount: 140,
    });
  });

  it("turn a blank form field into a cleared value, and show the service's message on bad input", async () => {
    const w = await seedWorld();
    signIn(w.couple.actor);
    await saveGeneralInfo({ ok: false }, form({ projectId: w.project.id, brideFirstName: "Riley", djArrival: "2:30 PM" }));
    await saveGeneralInfo({ ok: false }, form({ projectId: w.project.id, djArrival: "" }));
    expect(await prisma.weddingDetails.findUniqueOrThrow({ where: { projectId: w.project.id } })).toMatchObject({
      brideFirstName: "Riley",
      djArrival: null,
    });

    const r = await addPlaylistSong({ ok: false }, form({ projectId: w.project.id, listType: "DO_NOT_PLAY", songName: "" }));
    expect(r).toEqual({ ok: false, message: "Song name is required" });
  });
});
