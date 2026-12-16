import { formatDate } from "@/lib/format-date";
import { adminWebhookLog } from "@/lib/services/payments";
import type { UserActor } from "@/lib/services/actor";
import { isDemoLoginEnabled } from "@/lib/demo-login";
import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { WebhooksPanel } from "./WebhooksPanel";

export const metadata = { title: "Webhooks" };

/** Outgoing webhooks. */
export default async function WebhooksPage() {
  const actor = await requireAdmin();
  return (
    <section>
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-ink md:text-4xl">Webhooks</h1>
        <p className="mt-2 max-w-2xl text-base text-muted">
          Send portal events to another system, like bookkeeping or a team chat. Each event is a signed POST; failed
          deliveries are retried for about 8 hours. The signature format and a working receiver are in the{" "}
          <Link href="/developers" className="font-medium text-brand-600 hover:text-brand-700">
            API reference
          </Link>
          .
        </p>
      </header>
      <WebhooksPanel />
      {isDemoLoginEnabled() && <WebhookLog actor={actor} />}
    </section>
  );
}

async function WebhookLog({ actor }: { actor: UserActor }) {
  const rows = await adminWebhookLog(actor);
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-semibold text-ink">Webhook log</h2>
      <p className="mt-2 text-sm text-muted">Latest 25 Stripe deliveries since the daily reset. Times are UTC.</p>
      <div className="mt-4 overflow-x-auto rounded-xl bg-white ring-1 ring-black/5">
        {rows.length === 0 ? (
          <p className="p-5 text-sm text-muted">No deliveries yet. Try paying a sent invoice in Client view.</p>
        ) : (
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="bg-surface-alt text-muted">
              <tr>
                {["Time (UTC)", "Event ID", "Type", "Signature verified", "Result"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-black/5">
                  <td className="px-4 py-3">{formatDate(row.receivedAt, "utcTime")}</td>
                  <td className="px-4 py-3 font-mono">{row.eventId ?? "—"}</td>
                  <td className="px-4 py-3">{row.type ?? "—"}</td>
                  <td className="px-4 py-3">{row.verified ? "Yes" : "No"}</td>
                  <td className="px-4 py-3 font-medium">{row.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
