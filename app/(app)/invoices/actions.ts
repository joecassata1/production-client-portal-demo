"use server";

import { revalidatePath } from "next/cache";
import { runAsActor, type ActionResult } from "@/lib/session";
import { formToObject } from "@/lib/services/fields";
import * as invoices from "@/lib/services/invoices";
import { parseDollarsToCents } from "./_money";

/**
 * Invoice server actions: thin wrappers over lib/services/invoices.ts,
 * which holds the rules (admin-only, status transitions, drafts-only
 * editing). These only adapt form input and refresh the pages.
 */

export type InvoiceState = ActionResult;

function revalidate(projectId: string, invoiceId?: string) {
  revalidatePath(`/admin/projects/${projectId}`);
  revalidatePath("/invoices");
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`);
}

export async function createInvoice(projectId: string): Promise<InvoiceState> {
  const r = await runAsActor((actor) => invoices.createInvoice(actor, projectId));
  if (r.ok) revalidate(projectId);
  return r;
}

export async function setInvoiceStatus(invoiceId: string, status: string): Promise<InvoiceState> {
  const r = await runAsActor((actor) => invoices.updateInvoice(actor, invoiceId, { status }));
  if (r.ok) revalidate(r.value.projectId, invoiceId);
  return r;
}

export async function deleteInvoice(invoiceId: string): Promise<InvoiceState> {
  const r = await runAsActor((actor) => invoices.deleteInvoice(actor, invoiceId));
  if (r.ok) revalidate(r.value.projectId);
  return r;
}

export async function updateInvoiceMeta(invoiceId: string, formData: FormData): Promise<InvoiceState> {
  const { dueAt, notes } = formToObject(formData);
  const r = await runAsActor((actor) => invoices.updateInvoice(actor, invoiceId, { dueAt, notes }));
  if (r.ok) revalidate(r.value.projectId, invoiceId);
  return r;
}

export async function addLineItem(
  invoiceId: string,
  _prev: InvoiceState,
  formData: FormData,
): Promise<InvoiceState> {
  const form = formToObject(formData);
  const unitCents = parseDollarsToCents(form.unitDollars ?? "");
  if (unitCents === null) return { ok: false, message: "Enter a valid dollar amount." };
  const r = await runAsActor((actor) =>
    invoices.addLineItem(actor, invoiceId, {
      description: form.description ?? "",
      quantity: Number(form.quantity ?? 1),
      unitCents,
    }),
  );
  if (r.ok) revalidate(r.value.projectId, invoiceId);
  return r;
}

export async function deleteLineItem(invoiceId: string, lineItemId: string): Promise<InvoiceState> {
  const r = await runAsActor((actor) => invoices.deleteLineItem(actor, invoiceId, lineItemId));
  if (r.ok) revalidate(r.value.projectId, invoiceId);
  return r;
}
