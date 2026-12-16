import { errorResponse } from "@/lib/api/route";
import { handleStripeWebhook } from "@/lib/services/payments";

/**
 * POST /api/v1/webhooks/stripe: Stripe's calls, authenticated by the
 * Stripe-Signature header instead of a session or token.
 * The raw body is verified byte for byte, so it's read as text, never parsed first.
 * 2xx tells Stripe to stop retrying; 4xx/5xx makes it retry with backoff.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const result = await handleStripeWebhook(await request.text(), request.headers.get("stripe-signature"));
    return Response.json({ data: { received: true, ...result } });
  } catch (err) {
    return errorResponse(err);
  }
}
