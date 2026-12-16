import "server-only";

import { z } from "zod";
import { invoiceNumber } from "@/app/(app)/invoices/_money";
import { prisma } from "@/lib/db";
import { publishEvent } from "@/lib/notify";
import { assertAdmin, assertProjectRead, found } from "@/lib/permissions";
import { isAdmin, type Actor } from "./actor";
import { conflict, notFound, parseInput } from "./errors";
import { optionalDate, optionalText, requiredText } from "./fields";

/**
 * Invoices. Admins create and manage them; couples see every invoice on
 * their project except drafts. Amounts are integer cents.
 *
 * Status rules (checkTransition below):
 *
 *   DRAFT ──send──▶ SENT ──mark paid──▶ PAID
 *     ▲               │  ▲                │
 *     └──back to draft┘  └──undo (manual)─┘
 *
 *  - Line items can only change while the invoice is a DRAFT, so the amount
 *    a couple sees (and pays through Stripe) can't move under them.
 *  - Sending needs at least one line item and a total above $0.
 *  - A PAID invoice can't be deleted, and can only be un-paid if the
 *    payment was marked by hand (not recorded from Stripe).
 *  - Only drafts can be deleted.
 */

export const INVOICE_STATUSES = ["DRAFT", "SENT", "PAID"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export type LineItemAmount = { quantity: number; unitCents: number };

export function invoiceTotalCents(lineItems: LineItemAmount[]): number {
  return lineItems.reduce((sum, li) => sum + li.quantity * li.unitCents, 0);
}

export type TransitionFacts = {
  lineItemCount: number;
  totalCents: number;
  /** Applied payments recorded from Stripe. They pin the invoice to PAID. */
  stripePaymentCount: number;
  /** Any recorded payment (applied, mismatched, or not-payable). Blocks returning to DRAFT. */
  anyPaymentCount?: number;
};

/** Returns null if `from → to` is allowed, or the reason it isn't. */
export function checkTransition(from: InvoiceStatus, to: InvoiceStatus, facts: TransitionFacts): string | null {
  if (from === to) return null;
  switch (`${from}->${to}`) {
    case "DRAFT->SENT":
      if (facts.lineItemCount === 0) return "Add at least one line item before sending.";
      if (facts.totalCents <= 0) return "An invoice must total more than $0 to be sent.";
      return null;
    case "SENT->DRAFT":
      return (facts.anyPaymentCount ?? facts.stripePaymentCount) > 0
        ? "This invoice has recorded payments and can't return to draft."
        : null;
    case "SENT->PAID":
      return null;
    case "PAID->SENT":
      return facts.stripePaymentCount > 0 ? "This invoice was paid through Stripe; it can't be un-paid." : null;
    default:
      return `An invoice can't go from ${from} to ${to}.`;
  }
}

const invoiceSelect = {
  id: true,
  projectId: true,
  number: true,
  status: true,
  issuedAt: true,
  dueAt: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  lineItems: {
    select: { id: true, description: true, quantity: true, unitCents: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  },
} as const;

type InvoiceRow = Awaited<ReturnType<typeof loadInvoice>>;

async function loadInvoice(id: string) {
  return prisma.invoice.findUnique({ where: { id }, select: invoiceSelect });
}

/** Adds the computed total so every caller shows the same number. */
function withTotal<T extends { lineItems: LineItemAmount[] }>(invoice: T) {
  return { ...invoice, totalCents: invoiceTotalCents(invoice.lineItems) };
}

/** Load an invoice the actor can see: 404 if missing, or a draft to a couple. */
async function readableInvoice(actor: Actor, id: string): Promise<NonNullable<InvoiceRow>> {
  const invoice = found(await loadInvoice(id), "Invoice");
  await assertProjectRead(actor, invoice.projectId);
  if (!isAdmin(actor) && invoice.status === "DRAFT") throw notFound("Invoice");
  return invoice;
}

export async function listInvoices(actor: Actor, projectId: string) {
  await assertProjectRead(actor, projectId);
  const invoices = await prisma.invoice.findMany({
    where: { projectId, ...(isAdmin(actor) ? {} : { status: { not: "DRAFT" } }) },
    select: invoiceSelect,
    orderBy: { number: "desc" },
  });
  return invoices.map(withTotal);
}

export async function getInvoice(actor: Actor, id: string) {
  return withTotal(await readableInvoice(actor, id));
}

const createSchema = z
  .object({ dueAt: optionalDate, notes: optionalText(2000) })
  .strict();

export async function createInvoice(actor: Actor, projectId: string, input: unknown = {}) {
  assertAdmin(actor);
  const d = parseInput(createSchema, input);
  await assertProjectRead(actor, projectId);
  // Portal-wide sequential number (PC-0001). One admin, low volume: max + 1.
  const last = await prisma.invoice.findFirst({ orderBy: { number: "desc" }, select: { number: true } });
  const invoice = await prisma.invoice.create({
    data: {
      projectId,
      number: (last?.number ?? 0) + 1,
      status: "DRAFT",
      issuedAt: new Date(),
      dueAt: d.dueAt,
      notes: d.notes,
    },
    select: invoiceSelect,
  });
  return withTotal(invoice);
}

const updateSchema = z
  .object({
    status: z.enum(INVOICE_STATUSES).optional(),
    dueAt: optionalDate.optional(),
    notes: optionalText(2000).optional(),
  })
  .strict();

export async function updateInvoice(actor: Actor, id: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(updateSchema, input);
  const invoice = found(await loadInvoice(id), "Invoice");

  if (d.status) {
    const [stripePaymentCount, anyPaymentCount] = await Promise.all([
      prisma.payment.count({ where: { invoiceId: id, outcome: "APPLIED" } }),
      prisma.payment.count({ where: { invoiceId: id } }),
    ]);
    const reason = checkTransition(invoice.status as InvoiceStatus, d.status, {
      lineItemCount: invoice.lineItems.length,
      totalCents: invoiceTotalCents(invoice.lineItems),
      stripePaymentCount,
      anyPaymentCount,
    });
    if (reason) throw conflict(reason);
  }

  const updated = await prisma.invoice.update({
    where: { id },
    data: {
      ...(d.status ? { status: d.status } : {}),
      ...(d.dueAt !== undefined ? { dueAt: d.dueAt } : {}),
      ...(d.notes !== undefined ? { notes: d.notes } : {}),
    },
    select: invoiceSelect,
  });
  const result = withTotal(updated);
  if (invoice.status === "DRAFT" && d.status === "SENT") {
    const number = invoiceNumber(result.number);
    await publishEvent({
      type: "invoice.sent",
      projectId: result.projectId,
      actorUserId: actor.userId,
      audience: "couple",
      title: `Invoice ${number} is ready`,
      body: `Total $${(result.totalCents / 100).toFixed(2)}`,
      href: { couple: `/client-portal/invoices/${id}`, admin: `/client-portal/invoices/${id}` },
      data: { projectId: result.projectId, invoiceId: id, number, totalCents: result.totalCents },
    });
  }
  return result;
}

export async function deleteInvoice(actor: Actor, id: string) {
  assertAdmin(actor);
  const invoice = found(await loadInvoice(id), "Invoice");
  if (invoice.status !== "DRAFT") {
    throw conflict("Only draft invoices can be deleted. Move it back to Draft first.");
  }
  const paymentCount = await prisma.payment.count({ where: { invoiceId: id } });
  if (paymentCount > 0) {
    throw conflict("An invoice with recorded payments can't be deleted.");
  }
  await prisma.invoice.delete({ where: { id } });
  return { id, projectId: invoice.projectId };
}

const lineItemSchema = z
  .object({
    description: requiredText(300, "Description"),
    quantity: z.number().int().min(1).max(10000),
    unitCents: z.number().int().min(-10_000_000).max(10_000_000),
  })
  .strict();

function assertDraft(invoice: { status: string }) {
  if (invoice.status !== "DRAFT") {
    throw conflict("Line items can only change while the invoice is a draft.");
  }
}

export async function addLineItem(actor: Actor, invoiceId: string, input: unknown) {
  assertAdmin(actor);
  const d = parseInput(lineItemSchema, input);
  const invoice = found(await loadInvoice(invoiceId), "Invoice");
  assertDraft(invoice);
  const lastSort = invoice.lineItems.at(-1)?.sortOrder ?? 0;
  await prisma.invoiceLineItem.create({
    data: { invoiceId, ...d, sortOrder: lastSort + 10 },
  });
  return withTotal(found(await loadInvoice(invoiceId), "Invoice"));
}

export async function deleteLineItem(actor: Actor, invoiceId: string, lineItemId: string) {
  assertAdmin(actor);
  const item = found(
    await prisma.invoiceLineItem.findUnique({
      where: { id: lineItemId },
      select: { invoiceId: true, invoice: { select: { status: true, projectId: true } } },
    }),
    "Line item",
  );
  if (item.invoiceId !== invoiceId) throw notFound("Line item");
  assertDraft(item.invoice);
  await prisma.invoiceLineItem.delete({ where: { id: lineItemId } });
  return { invoiceId, projectId: item.invoice.projectId };
}
