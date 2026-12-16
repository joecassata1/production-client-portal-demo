"use client";

import { formatDate } from "@/lib/format-date";
import { useCallback, useEffect, useState } from "react";
import { EVENT_TYPES, MAX_ATTEMPTS, WEBHOOK_LIMITS, type EventType } from "@/services/notifications/src/contract";

type Endpoint = {
  id: string;
  url: string;
  description: string | null;
  events: EventType[];
  active: boolean;
  secretPrefix: string;
  createdAt: string;
};
type Attempt = { attempt: number; statusCode: number | null; error: string | null; durationMs: number; createdAt: string };
type Delivery = {
  id: string;
  eventId: string;
  eventType: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  attempts: number;
  nextAttemptAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
  attemptLog: Attempt[];
};

const EVENT_LABEL: Record<EventType, string> = {
  "message.created": "New message",
  "invoice.sent": "Invoice sent to a couple",
  "payment.received": "Payment received (Stripe)",
  "milestone.due": "Milestone due within 3 days",
};

const STATUS_STYLE: Record<Delivery["status"], string> = {
  SUCCEEDED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  FAILED: "bg-red-50 text-red-800 ring-red-200",
};


async function send<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init?.body ? { ...init, headers: { "content-type": "application/json" } } : init);
  if (res.status === 204) return undefined as T;
  const body = (await res.json()) as { data?: T; error?: { message: string } };
  if (!res.ok) throw new Error(body.error?.message ?? `Request failed (${res.status})`);
  return body.data as T;
}

/**
 * Outgoing webhooks, admin view. Everything here goes through
 * the public API (/client-portal/api/v1/webhook-endpoints), the same calls a script would make.
 */
export function WebhooksPanel() {
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<{ url: string; secret: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setEndpoints(await send<Endpoint[]>("/client-portal/api/v1/webhook-endpoints"));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="flex flex-col gap-8">
      {newSecret && (
        <div role="status" className="rounded-lg border border-gold-300 bg-champagne-50 p-5">
          <p className="text-sm font-semibold text-ink">Save this signing secret now. It won&rsquo;t be shown again.</p>
          <p className="mt-1 text-xs text-muted">For {newSecret.url}</p>
          <input
            readOnly
            value={newSecret.secret}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-3 w-full rounded-md border border-black/15 bg-white px-3 py-2 font-mono text-xs"
            aria-label="Signing secret"
          />
          <button type="button" onClick={() => setNewSecret(null)} className="mt-3 text-sm font-medium text-brand-700 hover:underline">
            I&rsquo;ve saved it
          </button>
        </div>
      )}

      <CreateForm
        disabled={(endpoints?.length ?? 0) >= WEBHOOK_LIMITS.maxEndpoints}
        onCreated={(e) => {
          setNewSecret({ url: e.url, secret: e.secret });
          void load();
        }}
      />

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {endpoints === null && !error && <p className="text-sm text-muted">Loading…</p>}
      {endpoints?.length === 0 && (
        <p className="rounded-md border border-dashed border-black/15 px-4 py-3 text-sm text-muted">No endpoints yet.</p>
      )}
      <ul className="flex flex-col gap-4">
        {endpoints?.map((e) => (
          <EndpointCard key={e.id} endpoint={e} onChanged={load} />
        ))}
      </ul>
    </div>
  );
}

function CreateForm({ disabled, onCreated }: { disabled: boolean; onCreated: (e: Endpoint & { secret: string }) => void }) {
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [events, setEvents] = useState<EventType[]>(["invoice.sent", "payment.received"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await send<Endpoint & { secret: string }>("/client-portal/api/v1/webhook-endpoints", {
        method: "POST",
        body: JSON.stringify({ url, events, ...(description.trim() ? { description } : {}) }),
      });
      setUrl("");
      setDescription("");
      onCreated(created);
    } catch (err) {
      setError((err as Error).message.replace(/^url: /, ""));
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="rounded-lg border border-black/10 bg-white p-5">
      <h2 className="text-sm font-semibold text-ink">Add an endpoint</h2>
      <p className="mt-1 text-xs text-muted">
        HTTPS only, with a hostname (no IP addresses). Up to {WEBHOOK_LIMITS.maxEndpoints} in the demo.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium text-ink">URL</span>
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://hooks.example.com/portal-events"
            className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium text-ink">Description (optional)</span>
          <input
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Bookkeeping sync"
            className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm"
          />
        </label>
      </div>
      <fieldset className="mt-4">
        <legend className="text-sm font-medium text-ink">Events</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {EVENT_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={events.includes(t)}
                onChange={(e) => setEvents((list) => (e.target.checked ? [...list, t] : list.filter((x) => x !== t)))}
              />
              <span>{EVENT_LABEL[t]}</span>
              <code className="text-[11px] text-muted">{t}</code>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || disabled || events.length === 0}
        className="mt-4 rounded-full bg-ink px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Adding…" : disabled ? "Limit reached" : "Add endpoint"}
      </button>
    </form>
  );
}

function EndpointCard({ endpoint: e, onChanged }: { endpoint: Endpoint; onChanged: () => void }) {
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const loadLog = useCallback(async () => setDeliveries(await send<Delivery[]>(`/client-portal/api/v1/webhook-endpoints/${e.id}/deliveries?limit=20`)), [e.id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      setNote((err as Error).message);
    }
    setBusy(false);
  }

  const test = () =>
    act(async () => {
      const d = await send<Delivery>(`/client-portal/api/v1/webhook-endpoints/${e.id}/test`, { method: "POST" });
      setNote(d.status === "SUCCEEDED" ? `Test delivered (HTTP ${d.lastStatusCode}).` : `Test failed: ${d.lastError}. It will be retried.`);
      setShowLog(true);
      await loadLog();
    });

  return (
    <li className="rounded-lg border border-black/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-all font-mono text-sm text-ink">{e.url}</p>
          {e.description && <p className="mt-0.5 text-sm text-muted">{e.description}</p>}
          <p className="mt-2 flex flex-wrap gap-1.5">
            {e.events.map((t) => (
              <span key={t} className="rounded bg-surface-alt px-1.5 py-0.5 text-[11px] font-medium text-muted">
                {t}
              </span>
            ))}
          </p>
          <p className="mt-2 text-xs text-muted">
            Secret {e.secretPrefix}… · added {formatDate(e.createdAt, "localTime")}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${e.active ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-black/5 text-muted ring-black/10"}`}>
          {e.active ? "On" : "Off"}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !e.active} onClick={test} className="rounded-full bg-ink px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
          Send test
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => act(async () => (await send(`/client-portal/api/v1/webhook-endpoints/${e.id}`, { method: "PATCH", body: JSON.stringify({ active: !e.active }) }), onChanged()))}
          className="rounded-full px-3 py-1.5 text-xs font-medium text-ink ring-1 ring-black/15 hover:bg-black/5 disabled:opacity-50"
        >
          {e.active ? "Turn off" : "Turn on"}
        </button>
        <button
          type="button"
          onClick={() => {
            setShowLog((s) => !s);
            if (!showLog) void act(loadLog);
          }}
          className="rounded-full px-3 py-1.5 text-xs font-medium text-ink ring-1 ring-black/15 hover:bg-black/5"
          aria-expanded={showLog}
        >
          {showLog ? "Hide deliveries" : "Deliveries"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirm(`Delete ${e.url} and its delivery log?`)) void act(async () => (await send(`/client-portal/api/v1/webhook-endpoints/${e.id}`, { method: "DELETE" }), onChanged()));
          }}
          className="rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:text-red-700 disabled:opacity-50"
        >
          Delete
        </button>
      </div>
      {note && (
        <p role="status" className="mt-3 text-sm text-ink">
          {note}
        </p>
      )}
      {showLog && (
        <div className="mt-4 border-t border-black/5 pt-4">
          {deliveries === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : deliveries.length === 0 ? (
            <p className="text-sm text-muted">Nothing sent yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {deliveries.map((d) => (
                <li key={d.id} className="text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_STYLE[d.status]}`}>{d.status.toLowerCase()}</span>
                    <code className="text-xs">{d.eventType}</code>
                    <span className="text-xs text-muted">{formatDate(d.createdAt, "localTime")}</span>
                    <span className="text-xs text-muted">
                      · attempt {d.attempts} of {MAX_ATTEMPTS}
                      {d.status === "PENDING" && d.nextAttemptAt && `, next ${formatDate(d.nextAttemptAt, "localTime")}`}
                    </span>
                  </p>
                  {d.attemptLog.length > 0 && (
                    <ol className="mt-1 flex flex-col gap-0.5 pl-4 text-xs text-muted">
                      {d.attemptLog.map((a) => (
                        <li key={a.attempt}>
                          #{a.attempt} {formatDate(a.createdAt, "localTime")}: {a.error ?? `HTTP ${a.statusCode}`} ({a.durationMs} ms)
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
