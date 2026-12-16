"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { createToken, revokeToken } from "@/lib/services/tokens";

export type CreateTokenState = ActionResult & { token?: string; name?: string };

/** Create a personal API token. The raw token comes back once, in this result. */
export async function createApiToken(_prev: CreateTokenState, formData: FormData): Promise<CreateTokenState> {
  const name = String(formData.get("name") ?? "");
  const r = await runAsActor((actor) =>
    createToken(actor, { name, expiresInDays: Number(formData.get("expiresInDays") ?? 90) }),
  );
  if (!r.ok) return { ok: false, message: r.message };
  revalidatePath("/settings/developer");
  return { ok: true, token: r.value.token, name: r.value.record.name };
}

export async function revokeApiToken(id: string): Promise<ActionResult> {
  const r = await runAsActor((actor) => revokeToken(actor, id));
  if (r.ok) revalidatePath("/settings/developer");
  return r;
}
