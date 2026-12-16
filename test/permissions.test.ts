import { describe, expect, it } from "vitest";
import { assertAdmin, assertProjectMember, assertProjectRead } from "@/lib/permissions";
import type { CrewActor } from "@/lib/services/actor";
import { MISSING_ID, seedWorld, setupTestDb } from "./db";

setupTestDb();

describe("assertProjectRead", () => {
  it("says 404 for a missing project and 403 for someone else's", async () => {
    const { couple, other, project } = await seedWorld();
    await expect(assertProjectRead(couple.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(assertProjectRead(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertProjectRead(couple.actor, project.id)).resolves.toBeUndefined();
  });

  it("lets a crew link read only its own project, and only when the caller allows crew", async () => {
    const { project, otherProject } = await seedWorld();
    const crew: CrewActor = { kind: "crew", projectId: project.id, tokenId: "t1" };
    await expect(assertProjectRead(crew, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertProjectRead(crew, project.id, { allowCrew: true })).resolves.toBeUndefined();
    await expect(assertProjectRead(crew, otherProject.id, { allowCrew: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("never treats a crew link as a project member", async () => {
    const { project } = await seedWorld();
    const crew: CrewActor = { kind: "crew", projectId: project.id, tokenId: "t1" };
    await expect(assertProjectMember(crew, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("assertAdmin", () => {
  it("passes admins and refuses couples", async () => {
    const { admin, couple } = await seedWorld();
    expect(() => assertAdmin(admin.actor)).not.toThrow();
    expect(() => assertAdmin(couple.actor)).toThrow(/Only an admin/);
  });
});
