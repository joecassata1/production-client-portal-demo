"use client";

import { formatDate } from "@/lib/format-date";
import { useCallback, useEffect, useState } from "react";

type CrewLink = {
  id: string;
  name: string;
  prefix: string;
  status: "active" | "revoked" | "expired";
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
};


const STATUS_STYLE: Record<CrewLink["status"], string> = {
  active: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  revoked: "bg-black/5 text-muted ring-black/10",
  expired: "bg-amber-50 text-amber-800 ring-amber-200",
};

/**
 * Crew links for one wedding: a read-only run-of-show link for
 * the DJ and crew on the night. Uses /client-portal/api/v1/projects/:id/crew-links and
 * DELETE /client-portal/api/v1/crew-links/:id, like any API client would.
 */
export function CrewLinksPanel({ projectId }: { projectId: string }) {
  const [links, setLinks] = useState<CrewLink[] | null>(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const endpoint = `/client-portal/api/v1/projects/${projectId}/crew-links`;

  const load = useCallback(async () => {
    const res = await fetch(endpoint);
    if (res.ok) setLinks(((await res.json()) as { data: CrewLink[] }).data);
    else setError("Crew links aren't available right now.");
  }, [endpoint]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCopied(false);
    const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const body = (await res.json()) as { data?: CrewLink & { url: string }; error?: { message: string } };
    if (res.ok && body.data) {
      setFresh({ name: body.data.name, url: body.data.url });
      setName("");
      await load();
    } else setError(body.error?.message ?? "Couldn't create the link.");
    setBusy(false);
  }

  async function revoke(link: CrewLink) {
    if (!confirm(`Turn off "${link.name}"? Anyone using it loses access on their next refresh.`)) return;
    const res = await fetch(`/client-portal/api/v1/crew-links/${link.id}`, { method: "DELETE" });
    if (!res.ok) setError("Couldn't turn the link off. Try again.");
    await load();
  }

  return (
    <section aria-labelledby="crew-heading" className="rounded-lg border border-black/10 bg-white p-5">
      <h2 id="crew-heading" className="text-sm font-semibold text-ink">
        Crew links
      </h2>
      <p className="mt-1 text-sm text-muted">
        A read-only run-of-show for the DJ and crew on the night: timeline, key songs, and contacts, on a phone. No sign-in
        needed, so treat the link like a key. Links expire two days after the wedding.
      </p>

      {fresh && (
        <div role="status" className="mt-4 rounded-md border border-gold-300 bg-champagne-50 p-4">
          <p className="text-sm font-semibold text-ink">Link for {fresh.name}. Copy it now: it won&rsquo;t be shown again.</p>
          <input readOnly value={fresh.url} onFocus={(e) => e.currentTarget.select()} aria-label="Crew link" className="mt-2 w-full rounded-md border border-black/15 bg-white px-3 py-2 font-mono text-xs" />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(fresh.url);
                  setCopied(true);
                } catch {
                  setError("Couldn't copy. Select the link and copy it instead.");
                }
              }}
              className="rounded-full bg-ink px-3 py-1.5 text-xs font-medium text-white"
            >
              {copied ? "Copied" : "Copy link"}
            </button>
            <a href={fresh.url} target="_blank" rel="noreferrer" className="rounded-full px-3 py-1.5 text-xs font-medium text-ink ring-1 ring-black/15 hover:bg-black/5">
              Open crew view
            </a>
            <button type="button" onClick={() => setFresh(null)} className="px-2 text-xs font-medium text-muted hover:text-ink">
              Done
            </button>
          </div>
        </div>
      )}

      <form onSubmit={create} className="mt-4 flex flex-wrap items-end gap-2">
        <label className="block min-w-48 flex-1 text-sm">
          <span className="font-medium text-ink">Who it&rsquo;s for</span>
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="DJ: Marcus" className="mt-1 w-full rounded-md border border-black/15 px-3 py-2 text-sm" />
        </label>
        <button type="submit" disabled={busy} className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Creating…" : "Create link"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {links && links.length > 0 && (
        <ul className="mt-4 divide-y divide-black/5">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-ink">{l.name}</span>{" "}
                <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_STYLE[l.status]}`}>{l.status}</span>
                <span className="block text-xs text-muted">
                  {l.prefix}… · {l.status === "active" ? `expires ${formatDate(l.expiresAt, "localTime")}` : `created ${formatDate(l.createdAt, "localTime")}`}
                  {l.lastUsedAt ? ` · last opened ${formatDate(l.lastUsedAt, "localTime")}` : " · not opened yet"}
                </span>
              </span>
              {l.status === "active" && (
                <button type="button" onClick={() => revoke(l)} className="text-xs font-medium text-muted hover:text-red-700">
                  Turn off
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
