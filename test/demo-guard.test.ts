import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ensureFreshDemoData, resetDemoData } from "@/lib/demo-seed";
import { makeProject, setupTestDb, stampEnvironment } from "./db";

setupTestDb();

/**
 * The reset deletes every project, so the database itself has to say it is
 * the demo. PORTAL_DEMO
 * plays no part here: these run with it unset.
 */
describe("the demo reset checks the database's environment stamp", () => {
  it.each([["no stamp at all", null], ["a production stamp", "production"]] as const)("refuses a database with %s and deletes nothing", async (_name, stamp) => {
    const real = await makeProject("A Real & Wedding");
    if (stamp) await stampEnvironment(stamp);

    await expect(resetDemoData()).rejects.toThrow(/not "demo"/);
    await expect(ensureFreshDemoData()).rejects.toThrow(/not "demo"/);

    expect((await prisma.project.findMany()).map((p) => p.id)).toEqual([real.id]);
  });

  it("resets a database stamped demo, and leaves the stamp in place", async () => {
    await makeProject("A Visitor's & Wedding");
    await stampEnvironment("demo");

    await resetDemoData();

    expect((await prisma.project.findMany({ orderBy: { title: "asc" } })).map((p) => p.title)).toEqual(["Jamie & Priya", "Morgan & Casey", "Riley & Sam"]);
    expect(await prisma.meta.findUnique({ where: { key: "environment" } })).toMatchObject({ value: "demo" });
  });
});
