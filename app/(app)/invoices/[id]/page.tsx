import { formatDate } from "@/lib/format-date";
import { COMPANY } from "@/lib/portal";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getSessionActor } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { getInvoice } from "@/lib/services/invoices";
import { listPayments, paymentsStatus, type PaymentOutcome } from "@/lib/services/payments";
import { Container } from "@/components/ui/Container";
import { PrintButton } from "../PrintButton";
import { formatCents, invoiceNumber } from "../_money";
import { isDemoLoginEnabled } from "@/lib/demo-login";
import { PayPanel } from "./PayPanel";

export const metadata = { title: "Invoice", robots: { index: false } };

/**
 * Print-styled invoice view. Visible to the project's couple members
 * and to admins. "Download / Print PDF" uses the browser print dialog
 * (no stored binary). The on-screen chrome is hidden in print via
 * `print:hidden`.
 *
 * Couples can pay a Sent invoice through Stripe (test mode);
 * payments Stripe confirmed are listed under the invoice.
 */
const OUTCOME_LABEL: Record<PaymentOutcome, { text: string; review: boolean }> = {
  APPLIED: { text: "Paid by card (Stripe)", review: false },
  AMOUNT_MISMATCH: { text: "Amount didn't match the invoice: needs review", review: true },
  NOT_PAYABLE: { text: "Invoice wasn't open for payment: needs review", review: true },
};

export default async function InvoiceView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { id } = await params;
  const { checkout } = await searchParams;
  const actor = await getSessionActor();
  if (!actor) redirect("/sign-in");

  // Drafts are invisible to couples; missing and not-yours both 404 here.
  let invoice;
  try {
    invoice = await getInvoice(actor, id);
  } catch (err) {
    if (err instanceof ServiceError) notFound();
    throw err;
  }
  const project = await prisma.project.findUnique({
    where: { id: invoice.projectId },
    select: { title: true },
  });
  const total = invoice.totalCents;
  const isAdminView = actor.role === "ADMIN";
  const payments = await listPayments(actor, invoice.id);
  // Only couples see the Pay panel, so only they need to ask the payments service.
  const setup = isAdminView ? null : await paymentsStatus();

  return (
    <Container width="narrow" className="py-10 md:py-14">
      {/* On-screen chrome — hidden when printing */}
      <div className="mb-8 flex items-center justify-between gap-4 print:hidden">
        <Link
          href={isAdminView ? `/admin/projects/${invoice.projectId}` : "/invoices"}
          className="text-sm font-medium text-muted hover:text-ink"
        >
          ← Back
        </Link>
        <PrintButton />
      </div>

      {!isAdminView && (
        <div className="print:hidden">
          <PayPanel
            demo={isDemoLoginEnabled()}
            invoiceId={invoice.id}
            status={invoice.status}
            amountLabel={formatCents(total)}
            ready={setup?.ready ?? false}
            reason={setup && !setup.ready ? setup.reason : null}
            checkout={checkout === "success" || checkout === "cancelled" ? checkout : null}
          />
        </div>
      )}

      {/* The invoice sheet */}
      <article className="rounded-xl bg-white p-8 ring-1 ring-black/5 md:p-12 print:rounded-none print:p-0 print:ring-0">
        <header className="flex items-start justify-between gap-6">
          <div>
            <p className="text-lg font-semibold tracking-tight text-ink">
              {COMPANY}
            </p>
            <p className="mt-1 text-sm text-muted">
              billing@example.com
            </p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-semibold tracking-tight text-ink">
              Invoice
            </p>
            <p className="mt-1 text-sm font-medium text-ink-soft">
              {invoiceNumber(invoice.number)}
            </p>
            <span
              className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                invoice.status === "PAID"
                  ? "bg-green-100 text-green-700"
                  : invoice.status === "SENT"
                    ? "bg-brand-50 text-brand-700"
                    : "bg-surface-alt text-muted"
              }`}
            >
              {invoice.status}
            </span>
          </div>
        </header>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Billed for
            </p>
            <p className="mt-1 text-sm text-ink">{project?.title}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Dates
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              Issued:{" "}
              {invoice.issuedAt
                ? formatDate(invoice.issuedAt)
                : "—"}
            </p>
            <p className="text-sm text-ink-soft">
              Due:{" "}
              {invoice.dueAt ? formatDate(invoice.dueAt) : "—"}
            </p>
          </div>
        </div>

        <table className="mt-8 w-full text-left text-sm">
          <thead className="border-b border-black/10 text-xs font-semibold uppercase tracking-wider text-muted">
            <tr>
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Unit</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lineItems.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-4 text-muted">
                  No line items yet.
                </td>
              </tr>
            ) : (
              invoice.lineItems.map((li) => (
                <tr key={li.id} className="border-b border-black/5">
                  <td className="py-3 text-ink">{li.description}</td>
                  <td className="py-3 text-right text-ink-soft">
                    {li.quantity}
                  </td>
                  <td className="py-3 text-right text-ink-soft">
                    {formatCents(li.unitCents)}
                  </td>
                  <td className="py-3 text-right text-ink">
                    {formatCents(li.quantity * li.unitCents)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} className="pt-4 text-right text-sm font-semibold text-ink">
                Total
              </td>
              <td className="pt-4 text-right text-lg font-semibold text-ink">
                {formatCents(total)}
              </td>
            </tr>
          </tfoot>
        </table>

        {payments.length > 0 && (
          <div className="mt-8 border-t border-black/10 pt-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Payments
            </p>
            <ul className="mt-2 divide-y divide-black/5 text-sm">
              {payments.map((p) => {
                const label = OUTCOME_LABEL[p.outcome as PaymentOutcome] ?? { text: p.outcome, review: true };
                return (
                  <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                    <span className="text-ink-soft">{formatDate(p.createdAt)}</span>
                    <span className={label.review ? "font-medium text-amber-700" : "text-ink-soft"}>
                      {label.text}
                      {p.stripePaymentIntentId && (
                        <span className="ml-2 font-mono text-xs text-muted">{p.stripePaymentIntentId}</span>
                      )}
                    </span>
                    <span className="font-medium text-ink">
                      {formatCents(p.amountCents)}
                      {p.currency !== "usd" && ` ${p.currency.toUpperCase()}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {invoice.notes && (
          <div className="mt-8 border-t border-black/10 pt-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              Notes
            </p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">
              {invoice.notes}
            </p>
          </div>
        )}
      </article>
    </Container>
  );
}
