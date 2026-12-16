"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const POLL_MS = 3000;
const MAX_POLLS = 10;

/**
 * Paying a Sent invoice. The button asks the API for a Stripe
 * Checkout page and goes there. Coming back with ?checkout=success doesn't
 * mark anything paid: only Stripe's webhook does. So until the invoice
 * shows Paid, this refreshes the page a few times while Stripe confirms.
 */
export function PayPanel({
  demo,
  invoiceId,
  status,
  amountLabel,
  ready,
  reason,
  checkout,
}: {
  demo: boolean;
  invoiceId: string;
  status: string;
  amountLabel: string;
  ready: boolean;
  reason: string | null;
  checkout: "success" | "cancelled" | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);
  const waiting = checkout === "success" && status === "SENT";

  useEffect(() => {
    if (!waiting || polls >= MAX_POLLS) return;
    const t = setTimeout(() => {
      setPolls((n) => n + 1);
      router.refresh();
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [waiting, polls, router]);

  if (status === "PAID") {
    return checkout === "success" ? <Banner tone="good">Payment received. Thank you!</Banner> : null;
  }
  if (status !== "SENT") return null;

  if (waiting) {
    return (
      <Banner tone="info">
        {polls < MAX_POLLS
          ? "Thanks! Stripe is confirming your payment. This page updates on its own in a few seconds."
          : "Stripe hasn't confirmed the payment yet. It can take a minute; check back shortly."}
      </Banner>
    );
  }

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/client-portal/api/v1/invoices/${invoiceId}/checkout`, { method: "POST" });
      const body = (await res.json()) as { data?: { url: string }; error?: { message: string } };
      if (!res.ok || !body.data) throw new Error(body.error?.message ?? "Couldn't start the payment.");
      window.location.assign(body.data.url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 rounded-xl bg-white p-5 ring-1 ring-black/5">
      {checkout === "cancelled" && <p className="mb-3 text-sm text-muted">Payment cancelled. Nothing was charged.</p>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-ink">Pay this invoice online</p>
          <p className="mt-0.5 text-xs text-muted">
            {demo && "Use test card 4242 4242 4242 4242, any future date and any CVC. "}
            {ready ? "Stripe test mode. No real money moves." : reason}
          </p>
        </div>
        <button
          type="button"
          onClick={pay}
          disabled={!ready || busy}
          className="rounded-full bg-brand-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-black/15 disabled:text-black/45"
        >
          {busy ? "Opening Stripe…" : `Pay ${amountLabel}`}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Banner({ tone, children }: { tone: "good" | "info"; children: React.ReactNode }) {
  return (
    <p
      role="status"
      className={`mb-6 rounded-xl px-5 py-3 text-sm font-medium ${
        tone === "good" ? "bg-green-50 text-green-800 ring-1 ring-green-600/20" : "bg-brand-50 text-brand-800 ring-1 ring-brand-600/20"
      }`}
    >
      {children}
    </p>
  );
}
