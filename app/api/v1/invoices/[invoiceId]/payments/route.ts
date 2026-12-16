import { ok, route } from "@/lib/api/route";
import { listPayments } from "@/lib/services/payments";

/** GET /api/v1/invoices/:invoiceId/payments: Stripe payments recorded for the invoice, oldest first. */
export const GET = route<{ invoiceId: string }>(async ({ actor, params }) => ok(await listPayments(actor, params.invoiceId)));
