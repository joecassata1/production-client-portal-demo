import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { listMessages, postMessage } from "@/lib/services/messages";
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  toggleMilestone,
  updateMilestone,
} from "@/lib/services/timeline";
import { MISSING_ID, seedWorld, setupTestDb } from "../db";

setupTestDb();

describe("message service", () => {
  it("happy path: couple and admin share one thread, oldest first", async () => {
    const { admin, couple, project } = await seedWorld();
    await postMessage(couple.actor, project.id, { body: "Can we add a slow song?" });
    await postMessage(admin.actor, project.id, { body: "  Absolutely.  " });
    const thread = await listMessages(couple.actor, project.id);
    expect(thread.map((m) => m.body)).toEqual(["Can we add a slow song?", "Absolutely."]);
    expect(thread.map((m) => m.authorName)).toEqual(["Riley User", "Production Company"]);
  });

  it("pages back through a long thread", async () => {
    const { couple, project } = await seedWorld();
    for (let i = 0; i < 5; i++) {
      await prisma.message.create({
        data: { projectId: project.id, authorId: couple.user.id, body: `m${i}`, createdAt: new Date(2026, 0, i + 1) },
      });
    }
    const latest = await listMessages(couple.actor, project.id, { limit: 2 });
    expect(latest.map((m) => m.body)).toEqual(["m3", "m4"]);
    const older = await listMessages(couple.actor, project.id, { limit: 2, before: latest[0].createdAt.toISOString() });
    expect(older.map((m) => m.body)).toEqual(["m1", "m2"]);
  });

  it("wrong user: can't read or post to another couple's thread", async () => {
    const { other, project } = await seedWorld();
    await expect(listMessages(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(postMessage(other.actor, project.id, { body: "hi" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("missing record and bad input", async () => {
    const { couple, project } = await seedWorld();
    await expect(postMessage(couple.actor, MISSING_ID, { body: "hi" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(postMessage(couple.actor, project.id, { body: "   " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(postMessage(couple.actor, project.id, { body: "x".repeat(4001) })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(postMessage(couple.actor, project.id, { body: "hi", category: "INVALID" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("tags messages with a fixed category enum and filters by category", async () => {
    const { admin, couple, project } = await seedWorld();
    const general = await postMessage(couple.actor, project.id, { body: "Quick check-in" });
    expect(general.category).toBe("GENERAL");
    const music = await postMessage(couple.actor, project.id, { body: "Can we play September?", category: "MUSIC" });
    expect(music.category).toBe("MUSIC");
    await postMessage(admin.actor, project.id, { body: "Deposit invoice sent", category: "BILLING" });

    const onlyMusic = await listMessages(couple.actor, project.id, { category: "MUSIC" });
    expect(onlyMusic.map((m) => m.body)).toEqual(["Can we play September?"]);
    const all = await listMessages(couple.actor, project.id);
    expect(all).toHaveLength(3);
  });
});

describe("timeline service", () => {
  it("happy path: admin adds, completes, and removes a milestone; the couple reads it", async () => {
    const { admin, couple, project } = await seedWorld();
    const m = await createMilestone(admin.actor, project.id, { title: "Final walkthrough", dueAt: "2026-11-01" });
    expect((await listMilestones(couple.actor, project.id)).map((x) => x.title)).toEqual(["Final walkthrough"]);
    expect((await toggleMilestone(admin.actor, m.id)).done).toBe(true);
    expect((await updateMilestone(admin.actor, m.id, { title: "Walkthrough call", dueAt: null })).dueAt).toBeNull();
    await deleteMilestone(admin.actor, m.id);
    expect(await listMilestones(admin.actor, project.id)).toHaveLength(0);
  });

  it("wrong user: couples can't manage milestones or read others'", async () => {
    const { admin, couple, other, project } = await seedWorld();
    const m = await createMilestone(admin.actor, project.id, { title: "Deposit due" });
    await expect(createMilestone(couple.actor, project.id, { title: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(toggleMilestone(couple.actor, m.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listMilestones(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("missing record and bad input", async () => {
    const { admin, project } = await seedWorld();
    await expect(toggleMilestone(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteMilestone(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createMilestone(admin.actor, project.id, { title: "x", dueAt: "next tuesday" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
});
