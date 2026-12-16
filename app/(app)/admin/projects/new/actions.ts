"use server";

import { actionUrl } from "@/lib/action-url";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { runAsActor } from "@/lib/session";
import { formToObject } from "@/lib/services/fields";
import { createProject as create } from "@/lib/services/projects";

export type CreateProjectState = {
  ok: boolean;
  message?: string;
  errors?: Partial<
    Record<"title" | "eventDate" | "venueName" | "venueCity" | "guestCount" | "status", string>
  >;
};

/** Create a project from the admin form. The rules live in lib/services/projects.ts. */
export async function createProject(
  _prev: CreateProjectState,
  formData: FormData,
): Promise<CreateProjectState> {
  const { guestCount, status, ...form } = formToObject(formData);
  const r = await runAsActor((actor) =>
    create(actor, {
      ...form,
      // The form sends text; the service takes the API's types.
      guestCount: guestCount === null ? null : Number(guestCount),
      status: status ?? undefined,
    }),
  );
  if (!r.ok) {
    const hasFieldErrors = Object.keys(r.fieldErrors).length > 0;
    return {
      ok: false,
      message: hasFieldErrors ? "Please fix the highlighted fields." : r.message,
      errors: r.fieldErrors,
    };
  }

  revalidatePath("/admin");
  redirect(actionUrl(`/admin/projects/${r.value.id}`));
}
