import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteFile, listFiles, openFile, uploadFile } from "@/lib/services/files";
import { FILE_LIMITS } from "@/services/files/src/contract";
import { MISSING_ID, seedWorld, setupTestDb, testEnv } from "../db";
import { pdfFile } from "../fixtures";

setupTestDb();

// Upload validation itself is tested with the files service (services/files/src/*.test.ts);
// these tests cover the app's side: who may do what, the rows, and the service being down.

describe("files (the app with the files service)", () => {
  it("happy path: upload, list, download, delete", async () => {
    const { couple, admin, project } = await seedWorld();
    const f = await uploadFile(couple.actor, project.id, pdfFile());
    expect(f).toMatchObject({ name: "contract.pdf", mimeType: "application/pdf", sizeBytes: 64, uploadedByName: "Riley User" });
    expect(f).not.toHaveProperty("storageKey");

    expect((await listFiles(admin.actor, project.id)).map((x) => x.id)).toEqual([f.id]);
    const { file, bytes } = await openFile(admin.actor, f.id);
    expect(file.name).toBe("contract.pdf");
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    await deleteFile(couple.actor, f.id);
    expect(await prisma.projectFile.count()).toBe(0);
  });

  it("wrong user: outsiders can't upload, list, or download; only the uploader or an admin deletes", async () => {
    const { admin, couple, other, project } = await seedWorld();
    await expect(uploadFile(other.actor, project.id, pdfFile())).rejects.toMatchObject({ code: "FORBIDDEN" });
    const byAdmin = await uploadFile(admin.actor, project.id, pdfFile("vendor.pdf"));
    await expect(listFiles(other.actor, project.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(openFile(other.actor, byAdmin.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Same project, but the couple didn't upload it.
    await expect(deleteFile(couple.actor, byAdmin.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await deleteFile(admin.actor, byAdmin.id);
  });

  it("missing record and bad input", async () => {
    const { couple, project } = await seedWorld();
    await expect(openFile(couple.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteFile(couple.actor, MISSING_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(uploadFile(couple.actor, "../../etc", pdfFile())).rejects.toMatchObject({ code: "NOT_FOUND" });
    const svg = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    await expect(uploadFile(couple.actor, project.id, svg)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await prisma.projectFile.count()).toBe(0);
  });

  it("a file whose bytes don't match its claimed type is refused", async () => {
    const { couple, project } = await seedWorld();
    const disguised = new File(["<html><script>alert(1)</script></html>"], "invoice.pdf", { type: "application/pdf" });
    await expect(uploadFile(couple.actor, project.id, disguised)).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringContaining("doesn't look like a PDF"),
    });
  });

  it("an oversized file is refused before it's sent to the service", async () => {
    const { couple, project } = await seedWorld();
    const huge = { name: "big.pdf", type: "application/pdf", size: FILE_LIMITS.maxFileBytes + 1, arrayBuffer: () => { throw new Error("read"); } } as unknown as File;
    await expect(uploadFile(couple.actor, project.id, huge)).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("too large") });
  });
});

describe("when the files service is down", () => {
  const down = new Proxy({}, { get: () => async () => { throw new Error("Worker threw exception"); } });
  let saved: unknown;
  afterEach(() => { testEnv().FILES = saved; });
  const takeDown = () => { saved = testEnv().FILES; testEnv().FILES = down; };

  it("uploads and downloads fail with a clear 503; listing still works", async () => {
    const { couple, project } = await seedWorld();
    const f = await uploadFile(couple.actor, project.id, pdfFile());
    takeDown();
    await expect(uploadFile(couple.actor, project.id, pdfFile("new.pdf"))).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message: "File storage is unavailable right now. Try again in a few minutes.",
    });
    await expect(openFile(couple.actor, f.id)).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect((await listFiles(couple.actor, project.id)).map((x) => x.id)).toEqual([f.id]);
  });

  it("deleting still removes the file for everyone (the bytes are left as an orphan, which the caps don't count)", async () => {
    const { couple, project } = await seedWorld();
    const f = await uploadFile(couple.actor, project.id, pdfFile());
    takeDown();
    await deleteFile(couple.actor, f.id);
    expect(await prisma.projectFile.count()).toBe(0);
  });

  it("with no binding at all, it's the same clear 503", async () => {
    const { couple, project } = await seedWorld();
    saved = testEnv().FILES;
    delete testEnv().FILES;
    await expect(uploadFile(couple.actor, project.id, pdfFile())).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});
