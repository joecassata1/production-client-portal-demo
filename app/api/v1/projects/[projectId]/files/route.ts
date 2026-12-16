import { created, ok, route } from "@/lib/api/route";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { ServiceError } from "@/lib/services/errors";
import { listFiles, uploadFile } from "@/lib/services/files";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId/files · POST multipart/form-data with a `file` field */
export const GET = route<P>(async ({ actor, params }) => ok(await listFiles(actor, params.projectId)));

export const POST = route<P>(async ({ actor, params, request }) => {
  // Uploads get a tighter cap than other calls, so one user can't spend
  // the demo's storage quota: 12 per 15 minutes per IP.
  const limit = await consumeRateLimit(`upload:ip:${clientIp(request.headers)}`, 12, 15 * 60);
  if (!limit.ok) throw new ServiceError("RATE_LIMITED", "Too many uploads. Try again in a few minutes.");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ServiceError("BAD_REQUEST", "Send multipart/form-data with a `file` field.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ServiceError("BAD_REQUEST", "No `file` field in the form.");
  return created(await uploadFile(actor, params.projectId, file));
});
