/**
 * Who is making a request. Every service function takes an Actor as its
 * first argument, so the same rules apply whether the call came from a
 * server action (session cookie), the REST API (session or API token), or a
 * crew link.
 *
 * - `user`: a signed-in person. `tokenId` is set when they came in through a
 *   personal API token instead of the session cookie.
 * - `crew`: a read-only crew link for one project. Not a user; it
 *   can read that project's run-of-show and nothing else.
 */
export type Role = "ADMIN" | "COUPLE";

export type UserActor = { kind: "user"; userId: string; role: Role; tokenId?: string };
export type CrewActor = { kind: "crew"; projectId: string; tokenId: string };
export type Actor = UserActor | CrewActor;

export function isAdmin(actor: Actor): boolean {
  return actor.kind === "user" && actor.role === "ADMIN";
}

export function toRole(value: unknown): Role {
  return value === "ADMIN" ? "ADMIN" : "COUPLE";
}
