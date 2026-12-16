import { noContent, route } from "@/lib/api/route";
import { deleteLineItem } from "@/lib/services/invoices";

/** DELETE /api/v1/invoices/:invoiceId/line-items/:lineItemId (admin, drafts only) */
export const DELETE = route<{ invoiceId: string; lineItemId: string }>(async ({ actor, params }) => {
  await deleteLineItem(actor, params.invoiceId, params.lineItemId);
  return noContent();
});
