/**
 * The files service's interface: what the portal app can
 * call over the FILES service binding (RPC). Plain types and constants
 * only, so the app can import them without the service's code.
 */

/** Demo-wide caps. They protect the free KV quota, not the wallet (KV fails instead of billing). */
export const FILE_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024, // 10 MB per file (a KV value can be up to 25 MB)
  maxUploadsPerDay: 100, // across the whole demo
  maxTotalBytes: 500 * 1024 * 1024, // 500 MB stored in total
};

export type StoreRequest = {
  projectId: string;
  /** The uploader's filename, for display only; it never reaches a storage key. */
  name: string;
  /** The browser's claimed MIME type; the bytes must match it. */
  type: string;
  bytes: ArrayBuffer;
  /** Optional KV expiration in seconds (used in demo mode as a safety net). */
  expirationTtlSec?: number;
};

export type StoreResult =
  | { ok: true; storageKey: string; name: string; mimeType: string; sizeBytes: number }
  | { ok: false; code: "VALIDATION" | "QUOTA"; message: string };

export interface FilesRpc {
  store(request: StoreRequest): Promise<StoreResult>;
  /** The file's bytes, or null if they're gone. */
  read(projectId: string, storageKey: string): Promise<ArrayBuffer | null>;
  remove(projectId: string, storageKey: string): Promise<void>;
  /** Delete every stored blob in the namespace (demo reset only). */
  purgeAll(): Promise<number>;
}
