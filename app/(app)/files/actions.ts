"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { deleteFile } from "@/lib/services/files";

export type FilesActionState = ActionResult;

/**
 * Delete a shared file. Only the uploader or an admin may; the rule lives in
 * lib/services/files.ts. Uploads go through the upload route handler
 * because server actions can't take raw multipart streams.
 */
export async function deleteProjectFile(id: string): Promise<FilesActionState> {
  const r = await runAsActor((actor) => deleteFile(actor, id));
  if (r.ok) {
    revalidatePath("/files");
    revalidatePath(`/admin/projects/${r.value.projectId}`);
  }
  return r;
}
