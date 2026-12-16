/**
 * The payments service's interface: what the portal app can
 * call over the PAYMENTS service binding (RPC). Plain types only, so the app
 * can import them without pulling in the service's code.
 *
 * Expected failures come back as { ok: false, code, message }. A thrown error
 * means the service itself is down or broken; the app turns that into a 503.
 */

export type PaymentsStatus = { ready: true } | { ready: false; reason: string };

export type CheckoutRequest = {
  invoiceId: string;
  projectId: string;
  amountCents: number;
  /** One line on Stripe's page, e.g. "Invoice PC-1002 · Riley & Sam". */
  description: string;
  successUrl: string;
  cancelUrl: string;
};

export type CheckoutResult =
  | { ok: true; id: string; url: string }
  | { ok: false; code: "NOT_CONFIGURED" | "STRIPE_ERROR"; message: string };

/** The parts of a verified Stripe event the portal acts on. */
export type VerifiedEvent = {
  eventId: string;
  type: string;
  /** Present for checkout.session.* events. */
  checkoutSession: {
    id: string;
    amountTotal: number | null;
    currency: string | null;
    paymentStatus: string;
    paymentIntentId: string | null;
    invoiceId: string | null;
  } | null;
};

export type VerifyResult =
  | { ok: true; event: VerifiedEvent }
  | { ok: false; code: "NOT_CONFIGURED" | "MISSING_SIGNATURE" | "TOO_LARGE" | "BAD_SIGNATURE" | "LIVE_MODE"; message: string };

export interface PaymentsRpc {
  status(): Promise<PaymentsStatus>;
  createCheckoutSession(request: CheckoutRequest): Promise<CheckoutResult>;
  verifyWebhook(payload: string, signature: string | null): Promise<VerifyResult>;
}
