import { COMPANY } from "@/lib/portal";
import "server-only";

import { invoiceNumber } from "@/app/(app)/invoices/_money";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/notify";
import { assertAdmin, assertUser } from "@/lib/permissions";
import { callService } from "@/lib/service-bindings";
import type { PaymentsStatus, VerifiedEvent } from "@/services/payments/src/contract";
import { isAdmin, type Actor } from "./actor";
import { conflict, forbidden, ServiceError } from "./errors";
import { getInvoice, invoiceTotalCents } from "./invoices";

/**
 * Stripe payments, test mode only.
 *
 * 1. A couple starts a Checkout Session for a Sent invoice. The amount comes
 *    from the invoice's line items on the server, never from the browser.
 * 2. Stripe calls the webhook. The signature is checked first; then the
 *    payment is recorded once (unique on event id and on session id) and
 *    the invoice flips to Paid only if Stripe's amount matches the total.
 *
 * Everything that talks to Stripe (keys, the library, signature checks)
 * lives in the separate payments service (services/payments);
 * this module keeps the rules and the Payment rows.
 *
 * Anything unexpected (wrong amount, invoice not Sent) is still recorded,
 * so money is never silently dropped; the admin sees it flagged.
 */

export const PAYMENT_OUTCOMES = ["APPLIED", "AMOUNT_MISMATCH", "NOT_PAYABLE"] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

const CURRENCY = "usd";
const MIN_CHARGE_CENTS = 50; // Stripe's minimum for USD

const paymentSelect = {
  id: true,
  invoiceId: true,
  amountCents: true,
  currency: true,
  outcome: true,
  stripePaymentIntentId: true,
  createdAt: true,
} as const;

export async function adminWebhookLog(actor: Actor) {
  assertAdmin(actor);
  if (process.env.PORTAL_DEMO !== "1") return [];
  return prisma.stripeWebhookLog.findMany({ orderBy: { id: "desc" }, take: 25 });
}

export async function listPayments(actor: Actor, invoiceId: string) {
  await getInvoice(actor, invoiceId); // same visibility as the invoice
  return prisma.payment.findMany({ where: { invoiceId }, select: paymentSelect, orderBy: { createdAt: "asc" } });
}

export async function createCheckout(actor: Actor, invoiceId: string, origin: string) {
  assertUser(actor);
  if (isAdmin(actor)) throw forbidden("Couples pay their own invoices. An admin can mark an invoice paid by hand.");
  const invoice = await getInvoice(actor, invoiceId);
  if (invoice.status === "PAID") throw conflict("This invoice is already paid.");
  if (invoice.status !== "SENT") throw conflict("Only sent invoices can be paid.");
  if (invoice.totalCents < MIN_CHARGE_CENTS) throw conflict("Stripe can't take a payment under $0.50.");

  const project = await prisma.project.findUnique({ where: { id: invoice.projectId }, select: { title: true } });
  const result = await callService("PAYMENTS", (p) =>
    p.createCheckoutSession({
      invoiceId: invoice.id,
      projectId: invoice.projectId,
      amountCents: invoice.totalCents,
      description: `Invoice ${invoiceNumber(invoice.number)} · ${project?.title ?? COMPANY}`,
      successUrl: `${origin}/client-portal/invoices/${invoice.id}?checkout=success`,
      cancelUrl: `${origin}/client-portal/invoices/${invoice.id}?checkout=cancelled`,
    }),
  );
  if (!result.ok) throw new ServiceError("UNAVAILABLE", result.message);
  return { url: result.url, sessionId: result.id, amountCents: invoice.totalCents };
}

/** Whether online payment can be offered, for the invoice page. Never throws: if the service is down, it says so. */
export async function paymentsStatus(): Promise<PaymentsStatus> {
  try {
    return await callService("PAYMENTS", (p) => p.status());
  } catch (err) {
    return { ready: false, reason: (err as Error).message };
  }
}

export type WebhookResult = {
  eventId: string;
  type: string;
  /** What happened: a payment outcome, or why nothing was recorded. */
  result: PaymentOutcome | "DUPLICATE" | "IGNORED" | "NOT_PAID_YET" | "UNKNOWN_INVOICE";
};

/**
 * Handle one Stripe webhook delivery. The payments service checks that it's
 * genuine; anything that isn't provably from Stripe is a 400 here.
 */
export async function handleStripeWebhook(payload: string, signature: string | null): Promise<WebhookResult> {
  const verified = await callService("PAYMENTS", (p) => p.verifyWebhook(payload, signature));
  const demo = process.env.PORTAL_DEMO === "1";
  if (!verified.ok) {
    // Never parse untrusted bodies for display. LIVE_MODE is refused after verification.
    if (demo) await prisma.stripeWebhookLog.create({
      data: { verified: verified.code === "LIVE_MODE", result: verified.code },
    });
    throw new ServiceError(verified.code === "NOT_CONFIGURED" ? "UNAVAILABLE" : "BAD_REQUEST", verified.message);
  }
  const { eventId, type, checkoutSession } = verified.event;
  const checkout = type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded";
  const result = checkout && checkoutSession ? await recordPayment(eventId, checkoutSession) : "IGNORED";
  if (demo) await prisma.stripeWebhookLog.create({ data: { eventId, type, verified: true, result } });
  return { eventId, type, result };
}

async function recordPayment(
  eventId: string,
  session: NonNullable<VerifiedEvent["checkoutSession"]>,
): Promise<WebhookResult["result"]> {
  // Delayed methods (bank debits) complete unpaid; async_payment_succeeded follows.
  if (session.paymentStatus !== "paid") return "NOT_PAID_YET";

  const earlier = await prisma.payment.findFirst({
    where: { OR: [{ stripeEventId: eventId }, { stripeSessionId: session.id }] },
    select: { id: true, invoiceId: true, outcome: true },
  });
  if (earlier) {
    // A retry, or a second event about the same payment. If the first attempt
    // stopped between recording and marking Paid, finish that step (it's safe to repeat).
    if (earlier.outcome === "APPLIED") await applyToInvoice(earlier.id, earlier.invoiceId);
    return "DUPLICATE";
  }

  const invoiceId = session.invoiceId;
  const invoice = invoiceId
    ? await prisma.invoice.findUnique({
        where: { id: invoiceId },
        select: { id: true, status: true, lineItems: { select: { quantity: true, unitCents: true } } },
      })
    : null;
  if (!invoice) {
    // e.g. the demo reset deleted it. Acknowledge so Stripe stops retrying; nothing to attach it to.
    console.warn("[payments] no invoice for Stripe event", eventId, invoiceId);
    return "UNKNOWN_INVOICE";
  }

  const amountCents = session.amountTotal ?? 0;
  const currency = session.currency ?? "";
  let outcome: PaymentOutcome =
    amountCents !== invoiceTotalCents(invoice.lineItems) || currency !== CURRENCY
      ? "AMOUNT_MISMATCH"
      : invoice.status !== "SENT"
        ? "NOT_PAYABLE"
        : "APPLIED";

  let payment;
  try {
    payment = await prisma.payment.create({
      data: {
        invoiceId: invoice.id,
        stripeEventId: eventId,
        stripeSessionId: session.id,
        stripePaymentIntentId: session.paymentIntentId,
        amountCents,
        currency,
        outcome,
      },
      select: { id: true },
    });
  } catch (err) {
    if (isUniqueViolation(err)) return "DUPLICATE"; // a concurrent delivery won the race
    throw err;
  }
  if (outcome === "APPLIED") outcome = await applyToInvoice(payment.id, invoice.id);
  if (outcome === "APPLIED") await announcePayment(invoice.id, amountCents);
  return outcome;
}

async function announcePayment(invoiceId: string, amountCents: number) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { number: true, projectId: true, project: { select: { title: true } } },
  });
  if (!invoice) return;
  const number = invoiceNumber(invoice.number);
  await publishEvent({
    type: "payment.received",
    projectId: invoice.projectId,
    actorUserId: null,
    audience: "admins",
    title: `Payment received: ${number}`,
    body: `$${(amountCents / 100).toFixed(2)} from ${invoice.project.title}, by card (Stripe test mode)`,
    href: { couple: `/client-portal/invoices/${invoiceId}`, admin: `/client-portal/invoices/${invoiceId}` },
    data: { projectId: invoice.projectId, invoiceId, number, amountCents },
  });
}

/**
 * Sent → Paid as a compare-and-set, so repeating it is harmless. If the
 * invoice changed in between (moved back to draft), the payment is flagged.
 */
async function applyToInvoice(paymentId: string, invoiceId: string): Promise<PaymentOutcome> {
  await prisma.invoice.updateMany({ where: { id: invoiceId, status: "SENT" }, data: { status: "PAID" } });
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
  if (invoice?.status === "PAID") return "APPLIED";
  await prisma.payment.update({ where: { id: paymentId }, data: { outcome: "NOT_PAYABLE" } });
  return "NOT_PAYABLE";
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e?.code === "P2002" || /UNIQUE constraint failed/i.test(e?.message ?? "");
}
