"use client";

import { useState } from "react";
import type { Operation } from "./_spec";

const METHOD_STYLE: Record<string, string> = {
  GET: "bg-brand-50 text-brand-800 ring-brand-200",
  POST: "bg-green-50 text-green-800 ring-green-200",
  PATCH: "bg-amber-50 text-amber-800 ring-amber-200",
  DELETE: "bg-red-50 text-red-800 ring-red-200",
};

/** Every operation, grouped by tag, each with a "Try it" panel. */
export function ApiExplorer({ operations, defaults }: { operations: Operation[]; defaults: Record<string, string> }) {
  const [token, setToken] = useState("");
  const tags = [...new Set(operations.map((o) => o.tag))];

  return (
    <div className="mt-10">
      <label className="block max-w-xl text-sm font-bold text-ink">
        Use a token instead of your session (optional)
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value.trim())}
          placeholder="rsp_…"
          autoComplete="off"
          className="mt-1.5 w-full rounded-md border border-black/10 bg-white px-3 py-2 font-mono text-sm font-normal"
        />
      </label>

      {tags.map((tag) => (
        <section key={tag} className="mt-10">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">{tag}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {operations
              .filter((o) => o.tag === tag)
              .map((op) => (
                <OperationCard key={op.id} op={op} token={token} defaults={defaults} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type Result = { status: number; ms: number; remaining: string | null; body: string };

function OperationCard({ op, token, defaults }: { op: Operation; token: string; defaults: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(op.params.map((p) => [p.name, p.in === "path" ? (defaults[p.name] ?? "") : ""])),
  );
  const [body, setBody] = useState(op.exampleBody ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  function url(): string {
    let path = op.path;
    const query = new URLSearchParams();
    for (const p of op.params) {
      const v = values[p.name] ?? "";
      if (p.in === "path") path = path.replace(`{${p.name}}`, encodeURIComponent(v));
      else if (p.in === "query" && v) query.set(p.name, v);
    }
    const qs = query.toString();
    return qs ? `${path}?${qs}` : path;
  }

  async function send() {
    setBusy(true);
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    for (const p of op.params) if (p.in === "header" && values[p.name]) headers[p.name] = values[p.name];
    let payload: BodyInit | undefined;
    if (op.multipart) {
      const form = new FormData();
      if (file) form.append("file", file);
      payload = form;
    } else if (op.exampleBody !== null) {
      headers["content-type"] = "application/json";
      payload = body;
    }
    const started = performance.now();
    try {
      const res = await fetch(url(), {
        method: op.method,
        headers,
        body: payload,
        credentials: token ? "omit" : "same-origin",
      });
      const type = res.headers.get("content-type") ?? "";
      const text = type.includes("json")
        ? JSON.stringify(await res.json(), null, 2)
        : res.status === 204
          ? "(no content)"
          : `(${type || "binary"}, ${res.headers.get("content-length") ?? "?"} bytes)`;
      setResult({
        status: res.status,
        ms: Math.round(performance.now() - started),
        remaining: res.headers.get("x-ratelimit-remaining"),
        body: text,
      });
    } catch (err) {
      setResult({ status: 0, ms: 0, remaining: null, body: String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl bg-white ring-1 ring-black/5">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3">
          <span className={`w-16 rounded px-2 py-0.5 text-center font-mono text-xs font-bold ring-1 ${METHOD_STYLE[op.method] ?? ""}`}>
            {op.method}
          </span>
          <code className="font-mono text-sm text-ink">{op.path}</code>
          <span className="text-sm text-muted">{op.summary}</span>
        </summary>
        <div className="border-t border-black/5 px-4 py-4">
          {op.description && <p className="whitespace-pre-line text-sm leading-relaxed text-muted">{op.description}</p>}

          {op.params.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {op.params.map((p) => (
                <label key={p.name} className="text-xs font-semibold text-ink">
                  {p.name} <span className="font-normal text-muted">({p.in}{p.required ? ", required" : ""})</span>
                  <input
                    value={values[p.name] ?? ""}
                    onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
                    className="mt-1 w-full rounded-md border border-black/10 px-2 py-1.5 font-mono text-xs font-normal"
                  />
                </label>
              ))}
            </div>
          )}

          {op.exampleBody !== null && (
            <label className="mt-4 block text-xs font-semibold text-ink">
              JSON body
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={Math.min(12, body.split("\n").length + 1)}
                spellCheck={false}
                className="mt-1 w-full rounded-md border border-black/10 p-2 font-mono text-xs font-normal"
              />
            </label>
          )}
          {op.multipart && (
            <label className="mt-4 block text-xs font-semibold text-ink">
              file
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block text-xs" />
            </label>
          )}

          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={send}
              disabled={busy}
              className="rounded-full bg-brand-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {busy ? "Sending…" : "Send"}
            </button>
            <code className="truncate font-mono text-xs text-muted">
              {op.method} {url()}
            </code>
          </div>

          {result && (
            <div className="mt-4" aria-live="polite">
              <p className="text-xs text-muted">
                <span className={`font-bold ${result.status < 400 ? "text-green-700" : "text-red-700"}`}>{result.status}</span>
                {" · "}
                {result.ms} ms{result.remaining !== null && ` · ${result.remaining} requests left this minute`}
              </p>
              <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-ink p-3 text-xs text-white">{result.body}</pre>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}
