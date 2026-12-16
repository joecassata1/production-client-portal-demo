import type { FilesRpc, StoreRequest, StoreResult } from "./contract";
import { FILE_LIMITS } from "./contract";
import { isValidProjectId, isValidStorageKey, newStorageKey, sanitizeDisplayName, validateUpload } from "./rules";

/**
 * The files service: the only code that touches the stored
 * bytes. It validates uploads (type, size, and that the bytes match the
 * type), enforces the demo-wide storage caps, and reads, writes, and deletes
 * blobs in Workers KV.
 *
 * The app keeps the rules about people (who may upload, download, or
 * delete) and the ProjectFile rows. This service reads those rows only to
 * count usage for the caps, so the caps cost no KV operations (KV Free
 * allows 1,000 writes a day).
 */

export type FilesEnv = {
  DB: D1Database;
  PORTAL_FILES: KVNamespace;
};

const key = (projectId: string, storageKey: string) => `${projectId}/${storageKey}`;

/** Prisma stores DateTime in D1 as ISO text with a "+00:00" offset; compare in the same format. */
const d1Timestamp = (ms: number) => new Date(ms).toISOString().replace("Z", "+00:00");

async function quotaProblem(db: D1Database, size: number): Promise<string | null> {
  const since = d1Timestamp(Date.now() - 24 * 60 * 60 * 1000);
  const [today, total] = await Promise.all([
    db.prepare(`SELECT count(*) AS n FROM "ProjectFile" WHERE "createdAt" >= ?`).bind(since).first<{ n: number }>(),
    db.prepare(`SELECT coalesce(sum("sizeBytes"), 0) AS bytes FROM "ProjectFile"`).first<{ bytes: number }>(),
  ]);
  if ((today?.n ?? 0) >= FILE_LIMITS.maxUploadsPerDay) {
    return "The demo's daily upload limit is reached. Try again tomorrow.";
  }
  if ((total?.bytes ?? 0) + size > FILE_LIMITS.maxTotalBytes) {
    return "The demo's storage is full. It frees up at the next reset.";
  }
  return null;
}

export function filesApi(env: FilesEnv): FilesRpc {
  return {
    async store(req: StoreRequest): Promise<StoreResult> {
      if (!isValidProjectId(req.projectId)) return { ok: false, code: "VALIDATION", message: "Invalid project." };
      const problem = validateUpload(req.type, req.bytes);
      if (problem) return { ok: false, code: "VALIDATION", message: problem };
      const quota = await quotaProblem(env.DB, req.bytes.byteLength);
      if (quota) return { ok: false, code: "QUOTA", message: quota };

      const storageKey = newStorageKey(req.type);
      const putOptions = req.expirationTtlSec ? { expirationTtl: req.expirationTtlSec } : undefined;
      await env.PORTAL_FILES.put(key(req.projectId, storageKey), req.bytes, putOptions);
      return { ok: true, storageKey, name: sanitizeDisplayName(req.name), mimeType: req.type, sizeBytes: req.bytes.byteLength };
    },

    async read(projectId: string, storageKey: string): Promise<ArrayBuffer | null> {
      if (!isValidProjectId(projectId) || !isValidStorageKey(storageKey)) return null;
      return env.PORTAL_FILES.get(key(projectId, storageKey), "arrayBuffer");
    },

    async remove(projectId: string, storageKey: string): Promise<void> {
      if (!isValidProjectId(projectId) || !isValidStorageKey(storageKey)) return;
      await env.PORTAL_FILES.delete(key(projectId, storageKey)); // deleting a missing key is a no-op
    },

    async purgeAll(): Promise<number> {
      let deleted = 0;
      let cursor: string | undefined;
      for (;;) {
        const page = await env.PORTAL_FILES.list(cursor ? { cursor } : undefined);
        await Promise.all(page.keys.map((k) => env.PORTAL_FILES.delete(k.name)));
        deleted += page.keys.length;
        if (page.list_complete || !page.cursor) break;
        cursor = page.cursor;
      }
      return deleted;
    },
  };
}
