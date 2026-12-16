"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { runAsActor } from "@/lib/session";
import { formToObject } from "@/lib/services/fields";
import { inviteMember } from "@/lib/services/projects";

export type InviteCoupleState = {
  ok: boolean;
  message?: string;
  errors?: Partial<Record<"email" | "firstName" | "lastName", string>>;
};

/** Invite a couple login to a project. The rules live in lib/services/projects.ts. */
export async function inviteCouple(
  projectId: string,
  _prev: InviteCoupleState,
  formData: FormData,
): Promise<InviteCoupleState> {
  // Light throttle even though this is admin-gated: keeps a stuck form or
  // a fat finger from creating a pile of invites. 10 per 15 min per IP.
  if (!(await consumeRateLimit(`invite:ip:${clientIp(await headers())}`, 10, 15 * 60)).ok) {
    return { ok: false, message: "Too many invites just now. Try again in a few minutes." };
  }

  const r = await runAsActor((actor) => inviteMember(actor, projectId, formToObject(formData)));
  if (!r.ok) {
    const hasFieldErrors = Object.keys(r.fieldErrors).length > 0;
    return {
      ok: false,
      message: hasFieldErrors ? "Please fix the highlighted fields." : r.message,
      errors: r.fieldErrors,
    };
  }

  revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true, message: `${r.value.email} added. They can now sign in with that Google account.` };
}
