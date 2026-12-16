import { created, ok, readJson, route } from "@/lib/api/route";
import { createInvoice, listInvoices } from "@/lib/services/invoices";

type P = { projectId: string };

/** GET /api/v1/projects/:projectId/invoices (couples never see drafts) · POST (admin) */
export const GET = route<P>(async ({ actor, params }) => ok(await listInvoices(actor, params.projectId)));

export const POST = route<P>(async ({ actor, params, request }) =>
  created(await createInvoice(actor, params.projectId, await readJson(request))),
);
