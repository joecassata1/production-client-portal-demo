import { noContent, ok, route } from "@/lib/api/route";
import { deleteFile, getFile } from "@/lib/services/files";

type P = { fileId: string };

/** GET /api/v1/files/:fileId (metadata) · DELETE (the uploader or an admin) */
export const GET = route<P>(async ({ actor, params }) => ok(await getFile(actor, params.fileId)));

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteFile(actor, params.fileId);
  return noContent();
});
