import { noContent, ok, readJson, route } from "@/lib/api/route";
import { deleteInvoice, getInvoice, updateInvoice } from "@/lib/services/invoices";

type P = { invoiceId: string };

/** GET /api/v1/invoices/:invoiceId · PATCH (admin: status, dueAt, notes) · DELETE (admin, drafts only) */
export const GET = route<P>(async ({ actor, params }) => ok(await getInvoice(actor, params.invoiceId)));

export const PATCH = route<P>(async ({ actor, params, request }) =>
  ok(await updateInvoice(actor, params.invoiceId, await readJson(request))),
);

export const DELETE = route<P>(async ({ actor, params }) => {
  await deleteInvoice(actor, params.invoiceId);
  return noContent();
});
