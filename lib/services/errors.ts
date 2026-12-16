import type { z } from "zod";

/**
 * The one error type the service layer throws. Server actions turn it into
 * `{ ok: false, message }`; the REST API turns it into
 * `{ error: { code, message } }` with the status from HTTP_STATUS below.
 * Services never know which caller they have.
 */
export type ServiceErrorCode =
  | "BAD_REQUEST" // malformed request (not JSON, bad query string)
  | "UNAUTHORIZED" // no valid session or token
  | "FORBIDDEN" // signed in, but not allowed to do this
  | "NOT_FOUND" // the record doesn't exist (or is invisible to this actor)
  | "CONFLICT" // valid request, but the record's current state forbids it
  | "VALIDATION" // well-formed body that fails the schema
  | "RATE_LIMITED"
  | "UNAVAILABLE"; // a dependency (Stripe, a service Worker) is down or unconfigured

export const HTTP_STATUS: Record<ServiceErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION: 422,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
};

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export const notFound = (what: string) => new ServiceError("NOT_FOUND", `${what} not found.`);
export const forbidden = (message = "You don't have access to this.") =>
  new ServiceError("FORBIDDEN", message);
export const conflict = (message: string) => new ServiceError("CONFLICT", message);

/** Parse `input` with a Zod schema or throw a VALIDATION error naming the first problem. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  throw new ServiceError(
    "VALIDATION",
    `${field}${issue?.message ?? "Invalid input."}`,
    parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  );
}
