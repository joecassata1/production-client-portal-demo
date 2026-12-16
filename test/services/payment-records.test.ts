import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { api } from "../api/client";
import { seedWorld, setupTestDb, stampEnvironment, TEST_STRIPE } from "../db";

setupTestDb();

async function sendFlaggedPayment(invoiceId: string, eventId: string, sessionId: string, amountCents: number) {
  const payload = JSON.stringify({
    id: eventId,
    object: "event",
    type: "checkout.session.completed",
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: sessionId,
        object: "checkout.session",
        amount_total: amountCents,
        currency: "usd",
        payment_status: "paid",
        payment_intent: `pi_${eventId}`,
        client_reference_id: invoiceId,
        metadata: { invoiceId },
      },
    },
  });
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: TEST_STRIPE.STRIPE_WEBHOOK_SECRET,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  return api("POST", "/api/v1/webhooks/stripe", { body: payload, headers: { "stripe-signature": signature } });
}

describe("payment permanence", () => {
  it("a flagged payment survives an attempt to revert and delete the invoice", async () => {
    const w = await seedWorld();
    const as = { as: w.admin.actor };
    const inv = (await api("POST", `/api/v1/projects/${w.project.id}/invoices`, { ...as, body: {} })).body.data;
    await api("POST", `/api/v1/invoices/${inv.id}/line-items`, {
      ...as,
      body: { description: "DJ", quantity: 1, unitCents: 150000 },
    });
    await api("PATCH", `/api/v1/invoices/${inv.id}`, { ...as, body: { status: "SENT" } });

    // Stripe says $1,000 was paid against a $1,500 invoice: recorded, flagged, invoice stays Sent.
    const hook = await sendFlaggedPayment(inv.id, "evt_scratch_1", "cs_test_scratch_1", 100000);
    expect(hook.body.data.result).toBe("AMOUNT_MISMATCH");
    expect(await prisma.payment.count()).toBe(1);

    const toDraft = await api("PATCH", `/api/v1/invoices/${inv.id}`, { ...as, body: { status: "DRAFT" } });
    expect(toDraft.status).toBe(409);

    const del = await api("DELETE", `/api/v1/invoices/${inv.id}`, as);
    expect(del.status).toBe(409);
    expect(await prisma.payment.count()).toBe(1);
  });

  it("rejects raw DELETE of Payment, its Invoice, or its Project on a production-stamped database", async () => {
    await stampEnvironment("production");
    const w = await seedWorld();
    const as = { as: w.admin.actor };
    const inv = (await api("POST", `/api/v1/projects/${w.project.id}/invoices`, { ...as, body: {} })).body.data;
    await api("POST", `/api/v1/invoices/${inv.id}/line-items`, {
      ...as,
      body: { description: "DJ", quantity: 1, unitCents: 150000 },
    });
    await api("PATCH", `/api/v1/invoices/${inv.id}`, { ...as, body: { status: "SENT" } });

    const hook = await sendFlaggedPayment(inv.id, "evt_prod_1", "cs_test_prod_1", 100000);
    expect(hook.body.data.result).toBe("AMOUNT_MISMATCH");
    expect(await prisma.payment.count()).toBe(1);

    await expect(prisma.payment.deleteMany({})).rejects.toThrow(/Payment rows are permanent/);
    await expect(prisma.invoice.delete({ where: { id: inv.id } })).rejects.toThrow(/Payment rows are permanent/);
    await expect(prisma.project.delete({ where: { id: w.project.id } })).rejects.toThrow(/Payment rows are permanent/);
    expect(await prisma.payment.count()).toBe(1);
  });
});
