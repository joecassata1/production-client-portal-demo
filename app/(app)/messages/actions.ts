"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { postMessage as post } from "@/lib/services/messages";

export type MessageState = ActionResult;

/**
 * Post to a project's thread. The rules (members and admins only, no posting
 * to an archived wedding as a couple) live in lib/services/messages.ts.
 */
export async function postMessage(
  projectId: string,
  _prev: MessageState,
  formData: FormData,
): Promise<MessageState> {
  const rawCategory = String(formData.get("category") ?? "").trim();
  const r = await runAsActor((actor) =>
    post(actor, projectId, {
      body: formData.get("body") ?? "",
      ...(rawCategory ? { category: rawCategory } : {}),
    }),
  );
  if (r.ok) {
    revalidatePath("/messages");
    revalidatePath(`/admin/projects/${projectId}`);
    revalidatePath("/admin/messages");
  }
  return r;
}
