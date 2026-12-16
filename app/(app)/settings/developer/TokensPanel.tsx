"use client";

import { formatDate } from "@/lib/format-date";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { createApiToken, revokeApiToken, type CreateTokenState } from "./actions";

export type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  status: "active" | "revoked" | "expired";
};


export function TokensPanel({ tokens }: { tokens: TokenRow[] }) {
  const [state, formAction, pending] = useActionState<CreateTokenState, FormData>(createApiToken, { ok: false });

  return (
    <div className="mt-10 flex flex-col gap-8">
      <form action={formAction} className="rounded-xl bg-white p-6 ring-1 ring-black/5">
        <h2 className="text-lg font-semibold text-ink">New token</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
          <Input label="Name" name="name" placeholder="e.g. Calendar sync script" required maxLength={80} />
          <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
            Expires in
            <select
              name="expiresInDays"
              defaultValue="90"
              className="rounded-md border border-black/10 bg-white px-3 py-2.5 text-sm font-normal text-ink"
            >
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
            </select>
          </label>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create token"}
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted">Demo accounts&rsquo; tokens expire at the next daily demo reset.</p>
        {!state.ok && state.message && <p className="mt-3 text-sm font-medium text-red-600">{state.message}</p>}
        {state.ok && state.token && <NewToken token={state.token} name={state.name ?? ""} />}
      </form>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">Your tokens</h2>
        {tokens.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-black/15 bg-white p-4 text-sm text-muted">
            No tokens yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-black/5 rounded-xl bg-white ring-1 ring-black/5">
            {tokens.map((t) => (
              <TokenItem key={t.id} token={t} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function NewToken({ token, name }: { token: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div role="status" className="mt-5 rounded-lg bg-brand-50 p-4 ring-1 ring-brand-200">
      <p className="text-sm font-semibold text-ink">
        &ldquo;{name}&rdquo; created. Copy it now: you won&rsquo;t be able to see it again.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code data-testid="new-token" className="min-w-0 flex-1 break-all rounded bg-white px-3 py-2 font-mono text-xs text-ink ring-1 ring-black/10">
          {token}
        </code>
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(token);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mt-3 text-xs text-muted">Try it:</p>
      <pre className="mt-1 overflow-x-auto rounded bg-ink p-3 text-xs text-white">
        {`curl -H "Authorization: Bearer ${token}" ${origin}/client-portal/api/v1/me`}
      </pre>
    </div>
  );
}

function TokenItem({ token }: { token: TokenRow }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const badge = {
    active: "bg-green-100 text-green-800",
    revoked: "bg-surface-alt text-muted",
    expired: "bg-surface-alt text-muted",
  }[token.status];

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">
          {token.name}{" "}
          <span className={`ml-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${badge}`}>{token.status}</span>
        </p>
        <p className="mt-0.5 font-mono text-xs text-muted">{token.prefix}…</p>
        <p className="mt-0.5 text-xs text-muted">
          Created {formatDate(token.createdAt)} · {token.status === "active" ? "expires" : "expired"} {formatDate(token.expiresAt)} ·{" "}
          {token.lastUsedAt ? `last used ${formatDate(token.lastUsedAt)}` : "never used"}
        </p>
        {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
      </div>
      {token.status === "active" && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await revokeApiToken(token.id);
              setError(r.ok ? null : (r.message ?? "Couldn't revoke it."));
            })
          }
          className="text-sm font-medium text-muted hover:text-red-600 disabled:opacity-50"
        >
          Revoke
        </button>
      )}
    </li>
  );
}
