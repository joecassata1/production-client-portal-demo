"use client";

import { BASE_PATH } from "@/lib/portal";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Segment = { text: string; match: boolean };
type Result = {
  kind: "event" | "itinerary" | "song" | "message" | "vendor";
  id: string;
  projectTitle: string;
  title: Segment[];
  snippet: Segment[];
  href: string;
};

const KIND_LABEL: Record<Result["kind"], string> = {
  event: "Event",
  itinerary: "Timeline",
  song: "Song",
  message: "Message",
  vendor: "Vendor",
};

const DEBOUNCE_MS = 150;

/**
 * Search as you type, in the portal header. Calls GET /client-portal/api/v1/search (the
 * public API, with the session cookie), debounced, and cancels the previous
 * request when a new one starts so slow answers can't overwrite fresh ones.
 * Keyboard: ↑/↓ to move, Enter to open, Esc to close.
 */
export function SearchBox({ showProject }: { showProject: boolean }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [serverMs, setServerMs] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const res = await fetch(`/client-portal/api/v1/search?q=${encodeURIComponent(term)}&limit=8`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { data: Result[] };
        setResults(body.data);
        setActive(body.data.length ? 0 : -1);
        setServerMs(/dur=([\d.]+)/.exec(res.headers.get("server-timing") ?? "")?.[1] ?? null);
        setStatus("done");
      } catch (err) {
        if ((err as Error).name !== "AbortError") setStatus("error");
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  // Close when clicking anywhere else.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const go = (r: Result) => {
    setOpen(false);
    router.push(r.href.slice(BASE_PATH.length) || "/");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      go(results[active]);
    }
  };

  const showPanel = open && q.trim().length >= 2 && status !== "idle";

  return (
    <div ref={boxRef} className="relative w-full max-w-xs">
      <input
        type="search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showPanel && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="Search events, songs, vendors, and messages"
        placeholder="Search…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          if (e.target.value.trim().length < 2) {
            setResults([]);
            setStatus("idle");
          }
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="w-full rounded-full bg-white/10 px-4 py-1.5 text-sm text-white placeholder:text-white/50 focus:bg-white/15 focus:outline-none focus:ring-2 focus:ring-gold-300/60"
      />
      {showPanel && (
        // Phones: span the viewport under the header. sm and up: hang from the box.
        <div className="fixed inset-x-4 top-16 z-50 overflow-hidden rounded-xl bg-white text-ink shadow-xl ring-1 ring-black/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[28rem]">
          <ul id={listId} role="listbox" aria-label="Search results" className="max-h-[70vh] overflow-y-auto py-1">
            {results.map((r, i) => (
              <li
                key={`${r.kind}-${r.id}-${i}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(r);
                }}
                className={`cursor-pointer px-4 py-2.5 ${i === active ? "bg-brand-50" : ""}`}
              >
                <p className="flex items-baseline gap-2 text-sm">
                  <span className="shrink-0 rounded bg-surface-alt px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                    {KIND_LABEL[r.kind]}
                  </span>
                  <span className="truncate font-medium">
                    <Highlight segments={r.title} />
                  </span>
                  {showProject && <span className="ml-auto shrink-0 text-xs text-muted">{r.projectTitle}</span>}
                </p>
                {r.snippet.length > 0 && (
                  <p className="mt-0.5 truncate text-xs text-muted">
                    <Highlight segments={r.snippet} />
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="border-t border-black/5 px-4 py-1.5 text-[11px] text-muted" aria-live="polite">
            {status === "loading" && results.length === 0
              ? "Searching…"
              : status === "error"
                ? "Search isn't available right now."
                : results.length === 0
                  ? `No matches for “${q.trim()}”.`
                  : `${results.length} result${results.length === 1 ? "" : "s"}${serverMs ? ` · ${serverMs} ms` : ""}`}
          </p>
        </div>
      )}
    </div>
  );
}

function Highlight({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.match ? (
          <mark key={i} className="rounded-sm bg-gold-300/50 px-0.5 text-inherit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}
