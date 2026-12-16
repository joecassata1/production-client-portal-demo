import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { CrewActor } from "@/lib/services/actor";
import { adminInbox } from "@/lib/services/messages";
import {
  adminGetProjectDetail,
  adminListArchivedProjects,
  adminListProjects,
} from "@/lib/services/projects";
import { seedWorld, setupTestDb } from "../db";

setupTestDb();

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function walkPages(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkPages(full));
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

describe("admin read models", () => {
  it("refuses couples and crew links on every admin read model", async () => {
    const { admin, couple, project } = await seedWorld();
    const crew: CrewActor = { kind: "crew", projectId: project.id, tokenId: "ccrewlink000000000000000" };

    for (const actor of [couple.actor, crew]) {
      await expect(adminListProjects(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(adminListArchivedProjects(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(adminGetProjectDetail(actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(adminInbox(actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }

    const list = await adminListProjects(admin.actor);
    expect(list.projects.map((p) => p.id)).toContain(project.id);
    const detail = await adminGetProjectDetail(admin.actor, project.id);
    expect(detail?.id).toBe(project.id);
    const inbox = await adminInbox(admin.actor, project.id);
    expect(inbox.selected?.id).toBe(project.id);
  });

  it("every admin page.tsx calls requireAdmin() and never imports @/lib/db directly", () => {
    const adminDir = join(ROOT, "app", "(app)", "admin");
    const pages = walkPages(adminDir);
    expect(pages.length).toBeGreaterThanOrEqual(6);

    for (const file of pages) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} must call requireAdmin()`).toMatch(/\brequireAdmin\s*\(/);
      expect(src, `${file} must not import @/lib/db directly`).not.toMatch(/from\s+["']@\/lib\/db["']/);
    }
  });
});
