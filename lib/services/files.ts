import { COMPANY } from "@/lib/portal";
import "server-only";

import { prisma } from "@/lib/db";
import { isDemoLoginEnabled } from "@/lib/demo-login";
import { assertProjectMember, assertProjectRead, found } from "@/lib/permissions";
import { callService } from "@/lib/service-bindings";
import { FILE_LIMITS } from "@/services/files/src/contract";
import { isAdmin, type Actor } from "./actor";
import { forbidden, notFound, ServiceError } from "./errors";

/**
 * Shared files on a project: contracts, vendor documents, photos. Anyone on
 * the project can upload and download; only the uploader or an admin can
 * delete. This module owns those rules and the ProjectFile rows. The bytes,
 * upload validation, and storage caps belong to the files service
 * (services/files), reached over the FILES binding.
 */

const fileSelect = {
  id: true,
  projectId: true,
  name: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
  uploadedById: true,
  uploadedBy: { select: { firstName: true, lastName: true, email: true, role: true } },
} as const;

type FileRow = {
  id: string;
  projectId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
  uploadedById: string | null;
  uploadedBy: { firstName: string | null; lastName: string | null; email: string; role: string } | null;
};

function toFile({ uploadedBy, ...f }: FileRow) {
  const uploadedByName = uploadedBy
    ? [uploadedBy.firstName, uploadedBy.lastName].filter(Boolean).join(" ") ||
      (uploadedBy.role === "ADMIN" ? COMPANY : uploadedBy.email)
    : null;
  return { ...f, uploadedByName };
}

export type ProjectFileDto = ReturnType<typeof toFile>;

export async function listFiles(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  const rows = await prisma.projectFile.findMany({
    where: { projectId },
    select: fileSelect,
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toFile);
}

export async function uploadFile(actor: Actor, projectId: string, file: File) {
  if (!/^[a-z0-9]{20,40}$/.test(projectId)) throw notFound("Project");
  const uploader = await assertProjectMember(actor, projectId);
  // A cheap early no, so an oversized upload isn't copied to the service; it re-checks everything.
  if (file.size > FILE_LIMITS.maxFileBytes) {
    throw new ServiceError("VALIDATION", `File too large. The limit is ${Math.round(FILE_LIMITS.maxFileBytes / (1024 * 1024))} MB.`);
  }

  const bytes = await file.arrayBuffer();
  const expirationTtlSec = isDemoLoginEnabled() ? 48 * 60 * 60 : undefined;
  const stored = await callService("FILES", (f) =>
    f.store({ projectId, name: file.name, type: file.type, bytes, expirationTtlSec }),
  );
  if (!stored.ok) throw new ServiceError(stored.code === "QUOTA" ? "RATE_LIMITED" : "VALIDATION", stored.message);

  try {
    const row = await prisma.projectFile.create({
      data: {
        projectId,
        uploadedById: uploader.userId,
        storageKey: stored.storageKey,
        name: stored.name,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
      },
      select: fileSelect,
    });
    return toFile(row);
  } catch (err) {
    // No row, so don't keep the bytes either (best effort).
    await callService("FILES", (f) => f.remove(projectId, stored.storageKey)).catch(() => {});
    throw err;
  }
}

export async function getFile(actor: Actor, id: string) {
  const file = found(await prisma.projectFile.findUnique({ where: { id }, select: fileSelect }), "File");
  await assertProjectRead(actor, file.projectId);
  return toFile(file);
}

/** Metadata plus bytes, for the download route. */
export async function openFile(actor: Actor, id: string) {
  const { storageKey, ...meta } = found(
    await prisma.projectFile.findUnique({ where: { id }, select: { ...fileSelect, storageKey: true } }),
    "File",
  );
  await assertProjectRead(actor, meta.projectId);
  const bytes = await callService("FILES", (f) => f.read(meta.projectId, storageKey));
  if (!bytes) throw notFound("File contents");
  return { file: toFile(meta), bytes };
}

export async function deleteFile(actor: Actor, id: string) {
  const file = found(
    await prisma.projectFile.findUnique({
      where: { id },
      select: { projectId: true, storageKey: true, uploadedById: true },
    }),
    "File",
  );
  const person = await assertProjectMember(actor, file.projectId);
  if (!isAdmin(person) && file.uploadedById !== person.userId) {
    throw forbidden("Only the person who uploaded a file (or an admin) can delete it.");
  }
  // Row first: if the files service is down, the bytes are left behind as
  // an orphan, never a row pointing at nothing. Orphans don't count toward
  // the caps (they count rows), and the file is gone for everyone either way.
  await prisma.projectFile.delete({ where: { id } });
  await callService("FILES", (f) => f.remove(file.projectId, file.storageKey)).catch(() => {});
  return { id, projectId: file.projectId };
}
