import { describe, expect, it } from "vitest";
import { makeProject, setupTestDb, testEnv } from "../../../test/db";
import { FILE_LIMITS } from "./contract";
import { isValidStorageKey, newStorageKey, sanitizeDisplayName, validateUpload } from "./rules";
import { filesApi, type FilesEnv } from "./service";

// The files service on its own: its rules, and store/read/remove against a
// real in-memory D1 (for the caps) and KV (for the bytes).

setupTestDb();

const enc = (s: string) => new TextEncoder().encode(s);
function bytes(head: number[] | Uint8Array, size = 64): ArrayBuffer {
  const b = new Uint8Array(size).fill(0x20);
  b.set(head);
  return b.buffer;
}
const PDF = bytes(enc("%PDF-1.7"));

describe("rules (pure)", () => {
  it("accepts each allowed type when its bytes match", () => {
    const riff = (kind: string) => bytes([...enc("RIFF"), 0, 0, 0, 0, ...enc(kind)]);
    const ftyp = (brand: string) => bytes([0, 0, 0, 0x18, ...enc("ftyp"), ...enc(brand)]);
    const ok: [string, ArrayBuffer][] = [
      ["application/pdf", PDF],
      ["image/jpeg", bytes([0xff, 0xd8, 0xff, 0xe0])],
      ["image/png", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      ["image/webp", riff("WEBP")],
      ["image/gif", bytes(enc("GIF89a"))],
      ["audio/mpeg", bytes(enc("ID3"))],
      ["audio/mpeg", bytes([0xff, 0xfb, 0x90])],
      ["audio/mp4", ftyp("M4A ")],
      ["audio/wav", riff("WAVE")],
      ["video/mp4", ftyp("isom")],
      ["video/quicktime", ftyp("qt  ")],
    ];
    for (const [type, b] of ok) expect(validateUpload(type, b), type).toBeNull();
  });

  it("refuses bytes that don't match the claimed type", () => {
    expect(validateUpload("image/png", PDF)).toMatch(/doesn't look like a PNG/);
    expect(validateUpload("application/pdf", bytes(enc("<html>")))).toMatch(/doesn't look like a PDF/);
    expect(validateUpload("audio/wav", bytes([...enc("RIFF"), 0, 0, 0, 0, ...enc("WEBP")]))).toMatch(/WAV/);
  });

  it("refuses unlisted types, empty files, and oversized files", () => {
    expect(validateUpload("image/svg+xml", bytes(enc("<svg")))).toMatch(/Unsupported file type/);
    expect(validateUpload("application/octet-stream", PDF)).toMatch(/Unsupported/);
    expect(validateUpload("application/pdf", new ArrayBuffer(0))).toMatch(/empty/);
    expect(validateUpload("application/pdf", bytes(enc("%PDF-"), FILE_LIMITS.maxFileBytes + 1))).toMatch(/too large/);
  });

  it("strips characters that could break the download header", () => {
    expect(sanitizeDisplayName('evil"\r\nname.pdf')).toBe("evilname.pdf");
    expect(sanitizeDisplayName("   ")).toBe("upload");
  });

  it("makes unguessable storage keys that never contain the filename", () => {
    const k = newStorageKey("application/pdf");
    expect(k).toMatch(/^[0-9a-f]{32}\.pdf$/);
    expect(isValidStorageKey(k)).toBe(true);
    expect(isValidStorageKey("../other/abc.pdf")).toBe(false);
  });
});

describe("store, read, remove", () => {
  const api = () => filesApi(testEnv() as unknown as FilesEnv);

  it("round-trips the bytes", async () => {
    const project = await makeProject();
    const r = await api().store({ projectId: project.id, name: 'Contract "final".pdf', type: "application/pdf", bytes: PDF });
    expect(r).toMatchObject({ ok: true, name: "Contract final.pdf", mimeType: "application/pdf", sizeBytes: 64 });
    if (!r.ok) return;
    expect(new Uint8Array((await api().read(project.id, r.storageKey))!)).toEqual(new Uint8Array(PDF));
    await api().remove(project.id, r.storageKey);
    expect(await api().read(project.id, r.storageKey)).toBeNull();
  });

  it("won't build a key from a malformed project id or storage key", async () => {
    expect(await api().store({ projectId: "../../etc", name: "x.pdf", type: "application/pdf", bytes: PDF })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await api().read("../../etc", "x")).toBeNull();
    const project = await makeProject();
    expect(await api().read(project.id, "../secret")).toBeNull();
  });

  it("enforces the daily upload cap, counted from D1 rows", async () => {
    const project = await makeProject();
    const db = (testEnv() as unknown as FilesEnv).DB;
    const now = new Date().toISOString().replace("Z", "+00:00");
    await db.batch(
      Array.from({ length: FILE_LIMITS.maxUploadsPerDay }, (_, i) =>
        db
          .prepare(`INSERT INTO "ProjectFile" ("id", "projectId", "storageKey", "name", "mimeType", "sizeBytes", "createdAt") VALUES (?, ?, ?, 'x.pdf', 'application/pdf', 64, ?)`)
          .bind(`cquotaquotaquota${String(i).padStart(8, "0")}`, project.id, `quota-${i}`, now),
      ),
    );
    expect(await api().store({ projectId: project.id, name: "one-more.pdf", type: "application/pdf", bytes: PDF })).toMatchObject({
      ok: false,
      code: "QUOTA",
      message: expect.stringContaining("daily upload limit"),
    });
  });

  it("enforces the total storage cap", async () => {
    const project = await makeProject();
    const db = (testEnv() as unknown as FilesEnv).DB;
    await db
      .prepare(`INSERT INTO "ProjectFile" ("id", "projectId", "storageKey", "name", "mimeType", "sizeBytes", "createdAt") VALUES ('cbigbigbigbigbigbigbig001', ?, 'big', 'big.mp4', 'video/mp4', ?, '2020-01-01T00:00:00.000+00:00')`)
      .bind(project.id, FILE_LIMITS.maxTotalBytes)
      .run();
    expect(await api().store({ projectId: project.id, name: "x.pdf", type: "application/pdf", bytes: PDF })).toMatchObject({
      ok: false,
      code: "QUOTA",
      message: expect.stringContaining("storage is full"),
    });
  });
});
