import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { addLineItem, createInvoice, updateInvoice } from "@/lib/services/invoices";
import type { UserActor } from "@/lib/services/actor";
import { adminWebhookLog, listPayments, paymentsStatus } from "@/lib/services/payments";
import { api } from "../api/client";
import { paymentsServiceEnv, seedWorld, setupTestDb, TEST_STRIPE, testEnv } from "../db";
import { stripeCalls, stripeFaults } from "../fake-stripe";

setupTestDb();

const WEBHOOK_SECRET = TEST_STRIPE.STRIPE_WEBHOOK_SECRET;
const TOTAL = 150000;

async function world() {
  const w = await seedWorld();
  const admin = w.admin.actor;
  const invoice = await createInvoice(admin, w.project.id);
  await addLineItem(admin, invoice.id, { description: "DJ package", quantity: 1, unitCents: 120000 });
  await addLineItem(admin, invoice.id, { description: "Uplighting", quantity: 4, unitCents: 7500 });
  await updateInvoice(admin, invoice.id, { status: "SENT" });
  const draft = await createInvoice(admin, w.project.id);
  return { ...w, invoice, draft };
}

// ---------- signed webhook deliveries ----------

let seq = 0;
type SessionFields = { amount_total: number; currency: string; payment_status: string; id: string; invoiceId: string | null };
function checkoutEvent(
  invoiceId: string | null,
  o: Partial<SessionFields> & { eventId?: string; type?: string; livemode?: boolean } = {},
) {
  seq++;
  return {
    id: o.eventId ?? `evt_test_${seq}`,
    object: "event",
    type: o.type ?? "checkout.session.completed",
    livemode: o.livemode ?? false,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: o.id ?? `cs_test_${seq}`,
        object: "checkout.session",
        amount_total: o.amount_total ?? TOTAL,
        currency: o.currency ?? "usd",
        payment_status: o.payment_status ?? "paid",
        payment_intent: `pi_test_${seq}`,
        client_reference_id: invoiceId,
        metadata: invoiceId ? { invoiceId } : {},
      },
    },
  };
}

async function sign(payload: string, opts: { secret?: string; timestamp?: number } = {}) {
  return Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: opts.secret ?? WEBHOOK_SECRET,
    timestamp: opts.timestamp,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
}

async function deliver(event: object, opts: { secret?: string; timestamp?: number; tamper?: boolean } = {}) {
  const payload = JSON.stringify(event);
  const signature = await sign(payload, opts);
  const body = opts.tamper ? payload.replace(`"amount_total":${TOTAL}`, '"amount_total":1') : payload;
  return api("POST", "/api/v1/webhooks/stripe", { body, headers: { "stripe-signature": signature } });
}

const invoiceStatus = async (id: string) => (await prisma.invoice.findUniqueOrThrow({ where: { id } })).status;

// ---------- switches: keys not added (the payments service's env), service down (the app's binding) ----------

const env = () => paymentsServiceEnv;
let savedBinding: unknown;
beforeEach(() => {
  stripeCalls.checkoutCreate.length = 0;
  savedBinding = testEnv().PAYMENTS;
});
afterEach(() => {
  vi.unstubAllEnvs();
  Object.assign(paymentsServiceEnv, TEST_STRIPE);
  testEnv().PAYMENTS = savedBinding;
});

describe("webhook: only Stripe can call it", () => {
  it("logs demo retries separately and never trusts an invalid delivery's fields", async () => {
    vi.stubEnv("PORTAL_DEMO", "1");
    const { invoice, admin, couple } = await world();
    const event = checkoutEvent(invoice.id);
    await deliver(event);
    await deliver(event);
    await deliver(event, { tamper: true });
    const metadata = { eventId: event.id, type: event.type, verified: true };
    await expect(adminWebhookLog(couple.actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await adminWebhookLog(admin.actor)).reverse()).toMatchObject([
      { ...metadata, result: "APPLIED" },
      { ...metadata, result: "DUPLICATE" },
      { eventId: null, type: null, verified: false, result: "BAD_SIGNATURE" },
    ]);
    expect(await prisma.payment.count()).toBe(1);
  });

  it("a valid signature marks the invoice Paid and records the payment", async () => {
    const { invoice } = await world();
    const r = await deliver(checkoutEvent(invoice.id));
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ received: true, type: "checkout.session.completed", result: "APPLIED" });
    expect(await invoiceStatus(invoice.id)).toBe("PAID");
    const payments = await prisma.payment.findMany();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ invoiceId: invoice.id, amountCents: TOTAL, currency: "usd", outcome: "APPLIED" });
    expect(payments[0].stripePaymentIntentId).toMatch(/^pi_test_/);
  });

  it("a bad signature is refused and changes nothing", async () => {
    const { invoice } = await world();
    // security-gate: ignore fake test-mode fixture secret, not real
    const r = await deliver(checkoutEvent(invoice.id), { secret: "whsec_someone_else" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: "bad_request", message: "Invalid Stripe signature." });
    expect(await prisma.payment.count()).toBe(0);
    expect(await invoiceStatus(invoice.id)).toBe("SENT");
  });

  it("a body changed after signing is refused", async () => {
    const { invoice } = await world();
    expect((await deliver(checkoutEvent(invoice.id), { tamper: true })).status).toBe(400);
    expect(await prisma.payment.count()).toBe(0);
  });

  it("a missing signature header is refused", async () => {
    const { invoice } = await world();
    const r = await api("POST", "/api/v1/webhooks/stripe", { body: JSON.stringify(checkoutEvent(invoice.id)) });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toBe("Missing Stripe-Signature header.");
  });

  it("a replay of an old delivery (over 5 minutes) is refused", async () => {
    const { invoice } = await world();
    const r = await deliver(checkoutEvent(invoice.id), { timestamp: Math.floor(Date.now() / 1000) - 600 });
    expect(r.status).toBe(400);
  });

  it("live-mode events are refused, even correctly signed", async () => {
    const { invoice } = await world();
    const r = await deliver(checkoutEvent(invoice.id, { livemode: true }));
    expect(r.status).toBe(400);
    expect(await invoiceStatus(invoice.id)).toBe("SENT");
  });

  it("answers 503 until the Stripe keys are added", async () => {
    const { invoice } = await world();
    env().STRIPE_WEBHOOK_SECRET = undefined;
    const r = await deliver(checkoutEvent(invoice.id));
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("unavailable");
  });
});

describe("webhook: each payment applies once", () => {
  it("a duplicate event is acknowledged but not applied twice", async () => {
    const { invoice } = await world();
    const event = checkoutEvent(invoice.id);
    expect((await deliver(event)).body.data.result).toBe("APPLIED");
    const again = await deliver(event);
    expect(again.status).toBe(200);
    expect(again.body.data.result).toBe("DUPLICATE");
    expect(await prisma.payment.count()).toBe(1);
  });

  it("a second event about the same checkout session is a duplicate too", async () => {
    const { invoice } = await world();
    await deliver(checkoutEvent(invoice.id, { id: "cs_test_same" }));
    const r = await deliver(checkoutEvent(invoice.id, { id: "cs_test_same", type: "checkout.session.async_payment_succeeded" }));
    expect(r.body.data.result).toBe("DUPLICATE");
    expect(await prisma.payment.count()).toBe(1);
  });

  it("a retry finishes the job if the first attempt stopped before marking Paid", async () => {
    const { invoice } = await world();
    const event = checkoutEvent(invoice.id);
    await prisma.payment.create({
      data: { invoiceId: invoice.id, stripeEventId: event.id, stripeSessionId: event.data.object.id, amountCents: TOTAL, currency: "usd", outcome: "APPLIED" },
    });
    expect(await invoiceStatus(invoice.id)).toBe("SENT"); // the crash left it here
    expect((await deliver(event)).body.data.result).toBe("DUPLICATE");
    expect(await invoiceStatus(invoice.id)).toBe("PAID");
  });
});

describe("webhook: money that doesn't add up is flagged, not applied", () => {
  it("a mismatched amount leaves the invoice Sent and records the payment for review", async () => {
    const { couple, invoice } = await world();
    const r = await deliver(checkoutEvent(invoice.id, { amount_total: TOTAL - 100 }));
    expect(r.status).toBe(200); // acknowledged, so Stripe doesn't retry forever
    expect(r.body.data.result).toBe("AMOUNT_MISMATCH");
    expect(await invoiceStatus(invoice.id)).toBe("SENT");
    const [p] = await listPayments(couple.actor, invoice.id);
    expect(p).toMatchObject({ amountCents: TOTAL - 100, outcome: "AMOUNT_MISMATCH" });
  });

  it("a different currency counts as a mismatch", async () => {
    const { invoice } = await world();
    expect((await deliver(checkoutEvent(invoice.id, { currency: "cad" }))).body.data.result).toBe("AMOUNT_MISMATCH");
    expect(await invoiceStatus(invoice.id)).toBe("SENT");
  });

  it("a payment for an invoice already marked paid by hand is flagged", async () => {
    const { admin, invoice } = await world();
    await updateInvoice(admin.actor, invoice.id, { status: "PAID" });
    expect((await deliver(checkoutEvent(invoice.id))).body.data.result).toBe("NOT_PAYABLE");
    expect(await prisma.payment.count({ where: { outcome: "NOT_PAYABLE" } })).toBe(1);
  });

  it("an invoice that no longer exists is acknowledged without a record", async () => {
    await world();
    const r = await deliver(checkoutEvent("cgoneafterthedemoreset00"));
    expect(r.status).toBe(200);
    expect(r.body.data.result).toBe("UNKNOWN_INVOICE");
    expect(await prisma.payment.count()).toBe(0);
  });

  it("an unpaid (delayed) session waits for the follow-up event", async () => {
    const { invoice } = await world();
    expect((await deliver(checkoutEvent(invoice.id, { payment_status: "unpaid" }))).body.data.result).toBe("NOT_PAID_YET");
    expect(await prisma.payment.count()).toBe(0);
  });

  it("other event types are acknowledged and ignored", async () => {
    const { invoice } = await world();
    const r = await deliver({ ...checkoutEvent(invoice.id), type: "charge.refunded" });
    expect(r.body.data.result).toBe("IGNORED");
    expect(await prisma.payment.count()).toBe(0);
  });
});

describe("a Stripe payment pins the invoice to Paid", () => {
  it("an admin can't un-pay it", async () => {
    const { admin, invoice } = await world();
    await deliver(checkoutEvent(invoice.id));
    await expect(updateInvoice(admin.actor, invoice.id, { status: "SENT" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("but can un-pay one marked paid by hand", async () => {
    const { admin, invoice } = await world();
    await updateInvoice(admin.actor, invoice.id, { status: "PAID" });
    expect((await updateInvoice(admin.actor, invoice.id, { status: "SENT" })).status).toBe("SENT");
  });
});

describe("checkout", () => {
  const checkout = (id: string, as: UserActor, body: unknown = {}) =>
    api("POST", `/api/v1/invoices/${id}/checkout`, { as, body });

  it("the amount comes from the server, whatever the browser sends", async () => {
    const { couple, invoice, project } = await world();
    const r = await checkout(invoice.id, couple.actor, { amount: 1, unit_amount: 1 });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//), amountCents: TOTAL });
    const params = stripeCalls.checkoutCreate[0] as Stripe.Checkout.SessionCreateParams;
    expect(params.mode).toBe("payment");
    expect(params.line_items).toEqual([
      { quantity: 1, price_data: { currency: "usd", unit_amount: TOTAL, product_data: { name: expect.stringContaining("Riley & Sam") } } },
    ]);
    expect(params.metadata).toEqual({ invoiceId: invoice.id, projectId: project.id });
    expect(params.client_reference_id).toBe(invoice.id);
    expect(params.success_url).toBe(`http://localhost:8788/client-portal/invoices/${invoice.id}?checkout=success`);
    expect(params.expires_at).toBeGreaterThan(Date.now() / 1000 + 30 * 60);
  });

  it("admins mark invoices paid by hand instead (403)", async () => {
    const { admin, invoice } = await world();
    expect((await checkout(invoice.id, admin.actor)).status).toBe(403);
  });

  it("another couple can't pay it, and a draft doesn't exist for couples", async () => {
    const { other, couple, invoice, draft } = await world();
    expect((await checkout(invoice.id, other.actor)).status).toBe(403);
    expect((await checkout(draft.id, couple.actor)).status).toBe(404);
  });

  it("a paid invoice can't be paid again (409)", async () => {
    const { couple, invoice } = await world();
    await deliver(checkoutEvent(invoice.id));
    const r = await checkout(invoice.id, couple.actor);
    expect(r.status).toBe(409);
    expect(stripeCalls.checkoutCreate).toHaveLength(0);
  });

  it("says payments are off until test keys are added, and refuses live keys", async () => {
    const { couple, invoice } = await world();
    env().STRIPE_SECRET_KEY = undefined;
    expect((await checkout(invoice.id, couple.actor)).body.error).toMatchObject({ code: "unavailable", message: expect.stringContaining("isn't set up yet") });
    // security-gate: ignore fake test-mode fixture key, not real
    env().STRIPE_SECRET_KEY = "sk_live_pretend";
    const r = await checkout(invoice.id, couple.actor);
    expect(r.status).toBe(503);
    expect(r.body.error.message).toContain("only Stripe test-mode keys");
    expect(stripeCalls.checkoutCreate).toHaveLength(0);
  });

  it("a Stripe outage is a clear 503, not a crash", async () => {
    const { couple, invoice } = await world();
    stripeFaults.failNext = true;
    const r = await checkout(invoice.id, couple.actor);
    expect(r.status).toBe(503);
    expect(r.body.error.message).toContain("Stripe couldn't start the payment");
  });
});

describe("when the payments service is down", () => {
  const down = new Proxy({}, { get: () => async () => { throw new Error("Worker threw exception"); } });

  it("paying fails with a clear 503, and the webhook asks Stripe to retry", async () => {
    const { couple, invoice } = await world();
    testEnv().PAYMENTS = down;
    const pay = await api("POST", `/api/v1/invoices/${invoice.id}/checkout`, { as: couple.actor, body: {} });
    expect(pay.status).toBe(503);
    expect(pay.body.error.message).toBe("Online payment is unavailable right now. Try again in a few minutes.");
    const hook = await deliver(checkoutEvent(invoice.id));
    expect(hook.status).toBe(503); // not 2xx, so Stripe retries later
    expect(await invoiceStatus(invoice.id)).toBe("SENT");
  });

  it("the invoice page still renders: it just can't offer payment", async () => {
    const { couple, invoice } = await world();
    testEnv().PAYMENTS = down;
    expect(await paymentsStatus()).toEqual({ ready: false, reason: "Online payment is unavailable right now. Try again in a few minutes." });
    expect(await listPayments(couple.actor, invoice.id)).toEqual([]); // history is the app's own data
  });
});
