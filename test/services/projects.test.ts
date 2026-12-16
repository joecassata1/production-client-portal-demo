import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createProject, getProject, inviteMember, listProjects, updateProject } from "@/lib/services/projects";
import { MISSING_ID, seedWorld, setupTestDb } from "../db";

setupTestDb();

describe("project service", () => {
  it("happy path: admin creates, updates, archives; lists reflect it", async () => {
    const { admin } = await seedWorld();
    const p = await createProject(admin.actor, {
      title: "  Casey & Morgan ",
      eventDate: "2027-06-12",
      guestCount: 90,
      status: "LEAD",
    });
    expect(p.title).toBe("Casey & Morgan");
    expect(p.eventDate?.toISOString()).toBe("2027-06-12T00:00:00.000Z");

    const updated = await updateProject(admin.actor, p.id, { status: "BOOKED", venueCity: "Lakeside, NY" });
    expect(updated).toMatchObject({ status: "BOOKED", venueCity: "Lakeside, NY", guestCount: 90 });

    await updateProject(admin.actor, p.id, { archived: true });
    expect((await listProjects(admin.actor)).map((x) => x.id)).not.toContain(p.id);
    expect((await listProjects(admin.actor, { archived: true })).map((x) => x.id)).toEqual([p.id]);
  });

  it("couples list and read only their own projects", async () => {
    const { couple, project } = await seedWorld();
    expect((await listProjects(couple.actor)).map((p) => p.id)).toEqual([project.id]);
    expect((await getProject(couple.actor, project.id)).title).toBe("Riley & Sam");
  });

  it("wrong user: couples can't read others' projects or manage any", async () => {
    const { couple, other, project } = await seedWorld();
    await expect(getProject(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createProject(couple.actor, { title: "Mine" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateProject(couple.actor, project.id, { title: "Hijacked" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      inviteMember(couple.actor, project.id, { email: "x@example.com", firstName: "X" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses to invite an admin address as a couple", async () => {
    const { admin, project } = await seedWorld();
    const saved = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "owner@example.com";
    try {
      await expect(
        inviteMember(admin.actor, project.id, { email: "Owner@Example.com", firstName: "O" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    } finally {
      process.env.ADMIN_EMAILS = saved;
    }
  });

  it("missing record: 404s", async () => {
    const { admin } = await seedWorld();
    await expect(getProject(admin.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateProject(admin.actor, MISSING_ID, { title: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      inviteMember(admin.actor, MISSING_ID, { email: "x@example.com", firstName: "X" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects bad input and unknown fields", async () => {
    const { admin, project } = await seedWorld();
    await expect(createProject(admin.actor, { title: "" })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "title: Title is required",
    });
    await expect(createProject(admin.actor, { title: "x", status: "MARRIED" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    await expect(updateProject(admin.actor, project.id, { invitedById: "someone" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("invites are idempotent and normalize the email", async () => {
    const { admin, project } = await seedWorld();
    const input = { email: "  New.Person@Example.com ", firstName: "New" };
    const first = await inviteMember(admin.actor, project.id, input);
    const again = await inviteMember(admin.actor, project.id, input);
    expect(first.email).toBe("new.person@example.com");
    expect(again.userId).toBe(first.userId);
    expect(await prisma.projectMember.count({ where: { projectId: project.id, userId: first.userId } })).toBe(1);
    await expect(inviteMember(admin.actor, project.id, { email: "nope", firstName: "N" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
});
