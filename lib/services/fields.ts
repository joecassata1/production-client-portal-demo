import { z } from "zod";

/**
 * Zod building blocks shared by the service schemas. The schemas describe
 * the API's JSON bodies; server actions convert FormData into the same shape
 * before calling a service (empty strings become null, dollars become cents).
 */

/** Required text: trimmed and capped; missing and blank give the same message. */
export const requiredText = (max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

/*
 * A key the caller left out must stay undefined ("don't touch it"), never
 * become null ("clear it"). Under Zod 4 a missing key still runs through
 * these transforms, even inside .optional() or .partial(), so each one
 * passes undefined through. Without that, every partial update cleared the
 * fields it didn't name (test/services/partial-updates.test.ts).
 */

/** Optional free text: trimmed, capped, and "" or null both mean "clear it". */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

/** A calendar date ("2026-10-03") or a full ISO timestamp; null clears it. */
export const optionalDate = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? new Date(v) : null));

/** Turn a FormData into a plain object, mapping empty fields to null. */
export function formToObject(formData: FormData): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value.trim() === "" ? null : value;
  }
  return out;
}
