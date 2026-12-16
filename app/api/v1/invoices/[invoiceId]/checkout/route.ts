import { created, publicOrigin, route } from "@/lib/api/route";
import { createCheckout } from "@/lib/services/payments";

/**
 * POST /api/v1/invoices/:invoiceId/checkout (the couple, Sent invoices only).
 * Starts a Stripe Checkout Session for the invoice total and returns its URL.
 */
export const POST = route<{ invoiceId: string }>(async ({ actor, params, request }) =>
  created(await createCheckout(actor, params.invoiceId, publicOrigin(request))),
);
