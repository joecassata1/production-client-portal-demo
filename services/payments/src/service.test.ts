import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { stripeCalls, stripeFaults } from "../../../test/fake-stripe";
import { paymentsApi } from "./service";

// The payments service on its own, with no app and no database.
// Stripe's API client is faked by test/setup.ts; signature checks are real.

// security-gate: ignore fake test-mode fixture keys, not real
const KEYS = { STRIPE_SECRET_KEY: "sk_test_service_suite", STRIPE_WEBHOOK_SECRET: "whsec_service_suite" };
const api = paymentsApi(KEYS);

const sign = (payload: string, secret = KEYS.STRIPE_WEBHOOK_SECRET) =>
  Stripe.webhooks.generateTestHeaderStringAsync({ payload, secret, cryptoProvider: Stripe.createSubtleCryptoProvider() });

const event = (type: string, object: Record<string, unknown>, livemode = false) =>
  JSON.stringify({ id: "evt_test_1", object: "event", type, livemode, created: 1, data: { object } });

const session = {
  id: "cs_test_1",
  object: "checkout.session",
  amount_total: 165000,
  currency: "usd",
  payment_status: "paid",
  payment_intent: "pi_test_1",
  client_reference_id: "cinvoiceinvoiceinvoice01",
  metadata: { invoiceId: "cinvoiceinvoiceinvoice01" },
};

beforeEach(() => {
  stripeCalls.checkoutCreate.length = 0;
});

describe("status: test keys only", () => {
  it("is ready with test keys", async () => {
    expect(await api.status()).toEqual({ ready: true });
  });

  it("says why it isn't ready: missing keys, or a live key", async () => {
    expect(await paymentsApi({}).status()).toMatchObject({ ready: false, reason: expect.stringContaining("haven't been added") });
    expect(await paymentsApi({ ...KEYS, STRIPE_SECRET_KEY: "sk_live_x" }).status()).toMatchObject({
      ready: false,
      reason: expect.stringContaining("only Stripe test-mode keys"),
    });
    // security-gate: ignore fake test-mode fixture key, not real
    expect(await paymentsApi({ ...KEYS, STRIPE_SECRET_KEY: "rk_test_restricted" }).status()).toEqual({ ready: true });
  });
});

describe("createCheckoutSession", () => {
  const request = {
    invoiceId: "cinvoiceinvoiceinvoice01",
    projectId: "cprojectprojectproject01",
    amountCents: 165000,
    description: "Invoice PC-1002 · Riley & Sam",
    successUrl: "http://localhost:8788/client-portal/invoices/x?checkout=success",
    cancelUrl: "http://localhost:8788/client-portal/invoices/x?checkout=cancelled",
  };

  it("asks Stripe for exactly the amount it was given, tagged with the invoice", async () => {
    expect(await api.createCheckoutSession(request)).toEqual({ ok: true, id: "cs_test_fake_1", url: "https://checkout.stripe.com/c/pay/cs_test_fake_1" });
    const params = stripeCalls.checkoutCreate[0] as Stripe.Checkout.SessionCreateParams;
    expect(params.line_items?.[0].price_data).toMatchObject({ currency: "usd", unit_amount: 165000 });
    expect(params.metadata).toEqual({ invoiceId: request.invoiceId, projectId: request.projectId });
    expect(params.payment_intent_data?.metadata).toEqual(params.metadata);
  });

  it("never calls Stripe without test keys", async () => {
    expect(await paymentsApi({ ...KEYS, STRIPE_SECRET_KEY: "sk_live_x" }).createCheckoutSession(request)).toMatchObject({ ok: false, code: "NOT_CONFIGURED" });
    expect(stripeCalls.checkoutCreate).toHaveLength(0);
  });

  it("turns a Stripe failure into a result, not an exception", async () => {
    stripeFaults.failNext = true;
    expect(await api.createCheckoutSession(request)).toMatchObject({ ok: false, code: "STRIPE_ERROR" });
  });
});

describe("verifyWebhook", () => {
  it("returns the checkout session's facts from a genuine event", async () => {
    const payload = event("checkout.session.completed", session);
    expect(await api.verifyWebhook(payload, await sign(payload))).toEqual({
      ok: true,
      event: {
        eventId: "evt_test_1",
        type: "checkout.session.completed",
        checkoutSession: {
          id: "cs_test_1",
          amountTotal: 165000,
          currency: "usd",
          paymentStatus: "paid",
          paymentIntentId: "pi_test_1",
          invoiceId: "cinvoiceinvoiceinvoice01",
        },
      },
    });
  });

  it("falls back to client_reference_id when metadata is missing", async () => {
    const payload = event("checkout.session.completed", { ...session, metadata: {} });
    const r = await api.verifyWebhook(payload, await sign(payload));
    expect(r.ok && r.event.checkoutSession?.invoiceId).toBe("cinvoiceinvoiceinvoice01");
  });

  it("has no session for other event types", async () => {
    const payload = event("charge.refunded", { id: "ch_1", object: "charge" });
    const r = await api.verifyWebhook(payload, await sign(payload));
    expect(r).toMatchObject({ ok: true, event: { type: "charge.refunded", checkoutSession: null } });
  });

  it("refuses anything not provably from Stripe (test mode)", async () => {
    const payload = event("checkout.session.completed", session);
    expect(await api.verifyWebhook(payload, null)).toMatchObject({ ok: false, code: "MISSING_SIGNATURE" });
    expect(await api.verifyWebhook(payload, await sign(payload, "whsec_other"))).toMatchObject({ ok: false, code: "BAD_SIGNATURE" });
    expect(await api.verifyWebhook(payload.replace("165000", "1"), await sign(payload))).toMatchObject({ ok: false, code: "BAD_SIGNATURE" });
    const live = event("checkout.session.completed", session, true);
    expect(await api.verifyWebhook(live, await sign(live))).toMatchObject({ ok: false, code: "LIVE_MODE" });
    const huge = " ".repeat(600 * 1024);
    expect(await api.verifyWebhook(huge, await sign(huge))).toMatchObject({ ok: false, code: "TOO_LARGE" });
    expect(await paymentsApi({}).verifyWebhook(payload, await sign(payload))).toMatchObject({ ok: false, code: "NOT_CONFIGURED" });
  });
});
