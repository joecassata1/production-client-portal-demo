import { created, readJson, route } from "@/lib/api/route";
import { addLineItem } from "@/lib/services/invoices";

/** POST /api/v1/invoices/:invoiceId/line-items (admin, drafts only). Returns the whole invoice. */
export const POST = route<{ invoiceId: string }>(async ({ actor, params, request }) =>
  created(await addLineItem(actor, params.invoiceId, await readJson(request))),
);
