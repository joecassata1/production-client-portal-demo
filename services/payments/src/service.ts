import type Stripe from "stripe";
import type { CheckoutRequest, CheckoutResult, PaymentsRpc, PaymentsStatus, VerifyResult } from "./contract";
import { stripeClient, verifyStripeEvent } from "./stripe-client";

/**
 * The payments service (decisions 004 and 008): the portal's only door to
 * Stripe. It holds the Stripe keys and the Stripe library; it has no
 * database. The app decides who may pay and what an invoice costs, then asks
 * this service to open a Checkout Session; Stripe's webhook comes back
 * through the app, which asks this service whether it's genuine.
 *
 * Test mode only, enforced here: a key that isn't sk_test_/rk_test_ counts
 * as not set up, and live-mode events are refused.
 */

export type PaymentsEnv = {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
};

const TEST_KEY = /^(sk|rk)_test_/;
const MAX_PAYLOAD_BYTES = 512 * 1024;
const CHECKOUT_TTL_SEC = 60 * 60; // Stripe allows 30 minutes to 24 hours

type Keys = { secretKey: string; webhookSecret: string };

function keys(env: PaymentsEnv): Keys | { reason: string } {
  const secretKey = env.STRIPE_SECRET_KEY;
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET;
  if (!secretKey || !webhookSecret) {
    return { reason: "Online payment isn't set up yet (Stripe test keys haven't been added)." };
  }
  if (!TEST_KEY.test(secretKey)) {
    return { reason: "Online payment is off: only Stripe test-mode keys are accepted here." };
  }
  return { secretKey, webhookSecret };
}

export function paymentsApi(env: PaymentsEnv): PaymentsRpc {
  return {
    async status(): Promise<PaymentsStatus> {
      const k = keys(env);
      return "reason" in k ? { ready: false, reason: k.reason } : { ready: true };
    },

    async createCheckoutSession(req: CheckoutRequest): Promise<CheckoutResult> {
      const k = keys(env);
      if ("reason" in k) return { ok: false, code: "NOT_CONFIGURED", message: k.reason };
      const metadata = { invoiceId: req.invoiceId, projectId: req.projectId };
      try {
        const session = await stripeClient(k.secretKey).checkout.sessions.create({
          mode: "payment",
          client_reference_id: req.invoiceId,
          metadata,
          payment_intent_data: { metadata },
          line_items: [
            { quantity: 1, price_data: { currency: "usd", unit_amount: req.amountCents, product_data: { name: req.description } } },
          ],
          success_url: req.successUrl,
          cancel_url: req.cancelUrl,
          expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_SEC,
        });
        if (!session.url) return { ok: false, code: "STRIPE_ERROR", message: "Stripe didn't return a checkout page." };
        return { ok: true, id: session.id, url: session.url };
      } catch (err) {
        const e = err as { type?: string; statusCode?: number; message?: string };
        console.error(`[payments] checkout create failed: ${e.type ?? "Error"} ${e.statusCode ?? ""} ${e.message ?? ""}`);
        return { ok: false, code: "STRIPE_ERROR", message: "Stripe couldn't start the payment. Try again in a minute." };
      }
    },

    async verifyWebhook(payload: string, signature: string | null): Promise<VerifyResult> {
      const k = keys(env);
      if ("reason" in k) return { ok: false, code: "NOT_CONFIGURED", message: k.reason };
      if (!signature) return { ok: false, code: "MISSING_SIGNATURE", message: "Missing Stripe-Signature header." };
      if (payload.length > MAX_PAYLOAD_BYTES) return { ok: false, code: "TOO_LARGE", message: "Payload too large." };
      let event: Stripe.Event;
      try {
        event = await verifyStripeEvent(payload, signature, k.webhookSecret);
      } catch {
        return { ok: false, code: "BAD_SIGNATURE", message: "Invalid Stripe signature." };
      }
      if (event.livemode) {
        return { ok: false, code: "LIVE_MODE", message: "Live-mode events are refused; this portal takes test payments only." };
      }
      const obj = event.data.object as { object?: string };
      const session = obj.object === "checkout.session" ? (obj as Stripe.Checkout.Session) : null;
      return {
        ok: true,
        event: {
          eventId: event.id,
          type: event.type,
          checkoutSession: session && {
            id: session.id,
            amountTotal: session.amount_total,
            currency: session.currency,
            paymentStatus: session.payment_status,
            paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null),
            invoiceId: session.metadata?.invoiceId ?? session.client_reference_id,
          },
        },
      };
    },
  };
}
