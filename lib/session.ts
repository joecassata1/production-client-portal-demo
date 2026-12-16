import "server-only";

import { auth } from "@/lib/auth";
import { toRole, type UserActor } from "@/lib/services/actor";
import { ServiceError } from "@/lib/services/errors";

/** The signed-in user as a service-layer Actor, or null when signed out. */
export async function getSessionActor(): Promise<UserActor | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  return { kind: "user", userId: session.user.id, role: toRole(session.user.role) };
}

export type ActionResult = { ok: boolean; message?: string };

type Failure = { ok: false; message: string; fieldErrors: Record<string, string> };

/**
 * The standard body of a server action: resolve the actor, call the
 * service, and turn a ServiceError into the `{ ok: false, message }` the
 * forms display (plus per-field messages for validation errors). Anything
 * else is a bug and propagates.
 */
export async function runAsActor<T>(
  fn: (actor: UserActor) => Promise<T>,
): Promise<{ ok: true; value: T } | Failure> {
  const actor = await getSessionActor();
  if (!actor) return { ok: false, message: "Your session expired. Sign in again.", fieldErrors: {} };
  try {
    return { ok: true, value: await fn(actor) };
  } catch (err) {
    if (!(err instanceof ServiceError)) throw err;
    const fieldErrors: Record<string, string> = {};
    if (err.code === "VALIDATION" && Array.isArray(err.details)) {
      for (const issue of err.details as { path: string; message: string }[]) {
        if (issue.path && !fieldErrors[issue.path]) fieldErrors[issue.path] = issue.message;
      }
    }
    return { ok: false, message: err.message, fieldErrors };
  }
}
