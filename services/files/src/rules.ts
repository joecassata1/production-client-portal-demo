import { FILE_LIMITS } from "./contract";

/**
 * Upload rules for the files service: what may be stored, and proof that
 * the bytes are what they claim to be.
 */

/**
 * Allowed types. Deliberately conservative: no SVG (scripts can hide in
 * it), no generic application/octet-stream, no archives.
 */
const TYPES: Record<string, { ext: string; label: string; matches: (b: Uint8Array) => boolean }> = {
  "application/pdf": { ext: "pdf", label: "PDF", matches: (b) => ascii(b, 0, "%PDF-") },
  "image/jpeg": { ext: "jpg", label: "JPG", matches: (b) => bytesAt(b, 0, [0xff, 0xd8, 0xff]) },
  "image/png": { ext: "png", label: "PNG", matches: (b) => bytesAt(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  "image/webp": { ext: "webp", label: "WEBP", matches: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP") },
  "image/gif": { ext: "gif", label: "GIF", matches: (b) => ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a") },
  "audio/mpeg": { ext: "mp3", label: "MP3", matches: (b) => ascii(b, 0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  "audio/mp4": { ext: "m4a", label: "M4A", matches: (b) => ascii(b, 4, "ftyp") },
  "audio/wav": { ext: "wav", label: "WAV", matches: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE") },
  "video/mp4": { ext: "mp4", label: "MP4", matches: (b) => ascii(b, 4, "ftyp") },
  "video/quicktime": { ext: "mov", label: "MOV", matches: (b) => ascii(b, 4, "ftyp") || ascii(b, 4, "moov") || ascii(b, 4, "wide") },
};

function bytesAt(b: Uint8Array, offset: number, expected: number[]): boolean {
  return expected.every((v, i) => b[offset + i] === v);
}

function ascii(b: Uint8Array, offset: number, text: string): boolean {
  return bytesAt(b, offset, [...text].map((c) => c.charCodeAt(0)));
}

export const ALLOWED_LABELS = Object.values(TYPES).map((t) => t.label).join(", ");

/** Everything that can be checked about an upload without storage: type, size, and the bytes themselves. */
export function validateUpload(type: string, bytes: ArrayBuffer): string | null {
  const rule = TYPES[type];
  if (!rule) return `Unsupported file type (${type || "unknown"}). Allowed: ${ALLOWED_LABELS}.`;
  if (bytes.byteLength === 0) return "The file is empty.";
  if (bytes.byteLength > FILE_LIMITS.maxFileBytes) {
    return `File too large. The limit is ${Math.round(FILE_LIMITS.maxFileBytes / (1024 * 1024))} MB.`;
  }
  // The browser's type is only a claim; the first bytes of a real file say what it is.
  if (!rule.matches(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength)))) {
    return `That file doesn't look like a ${rule.label}. Its contents don't match its type.`;
  }
  return null;
}

/** Keep the uploader's name for display and Content-Disposition, minus anything that could break that header. */
export function sanitizeDisplayName(raw: string): string {
  return raw.replace(/[\r\n"]/g, "").trim().slice(0, 200) || "upload";
}

/**
 * Project ids become part of storage keys, so only cuid-shaped ids are
 * accepted: no "/", "..", or dots that could reach another project's files.
 */
export function isValidProjectId(projectId: string): boolean {
  return /^[a-z0-9]{20,40}$/.test(projectId);
}

/** A fresh, unguessable storage key ("{32 hex}.{ext}"); the original filename never appears in it. */
export function newStorageKey(type: string): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex}.${TYPES[type]?.ext ?? "bin"}`;
}

export function isValidStorageKey(storageKey: string): boolean {
  return /^[0-9a-f]{32}\.[a-z0-9]{2,4}$/.test(storageKey);
}
