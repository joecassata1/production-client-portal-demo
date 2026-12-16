"use client";

import { useEffect, useState } from "react";
import { GoogleG } from "@/components/ui/GoogleG";

type Feed = { url: string; webcalUrl: string; createdAt: string };

/** Google Calendar's "add by URL" screen, pre-filled with the feed. */
function googleCalendarUrl(feed: Feed): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feed.webcalUrl)}`;
}

/**
 * "Add to your calendar": one click subscribes Google
 * Calendar or Apple Calendar to the project's secret feed. The feed is
 * created on first use through /client-portal/api/v1/projects/:id/calendar-feed (session
 * cookie), so its link is built from the real origin.
 */
export function CalendarSubscribe({ projectId }: { projectId: string }) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "busy" | "error">("loading");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endpoint = `/client-portal/api/v1/projects/${projectId}/calendar-feed`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(endpoint);
      if (cancelled) return;
      if (res.ok) setFeed(((await res.json()) as { data: Feed }).data);
      setStatus(res.ok || res.status === 404 ? "ready" : "error");
    })().catch(() => !cancelled && setStatus("error"));
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  async function call(method: "POST" | "DELETE"): Promise<Feed | null> {
    setStatus("busy");
    setError(null);
    setCopied(false);
    try {
      const res = await fetch(endpoint, { method });
      if (!res.ok) throw new Error(((await res.json()) as { error?: { message?: string } }).error?.message ?? "Something went wrong.");
      const next = method === "POST" ? ((await res.json()) as { data: Feed }).data : null;
      setFeed(next);
      return next;
    } catch (err) {
      setError((err as Error).message);
      return null;
    } finally {
      setStatus("ready");
    }
  }

  async function addTo(app: "google" | "apple") {
    // Open Google's tab inside the click, before any await, so popup
    // blockers allow it; point it at the feed once we have one.
    const tab = app === "google" ? window.open("", "_blank") : null;
    const current = feed ?? (await call("POST"));
    if (!current) {
      tab?.close();
      return;
    }
    if (app === "google") {
      if (tab) tab.location.href = googleCalendarUrl(current);
      else window.location.href = googleCalendarUrl(current);
    } else {
      window.location.href = current.webcalUrl;
    }
  }

  async function copy() {
    if (!feed) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the link and copy it instead.");
    }
  }

  const busy = status === "busy";

  return (
    <section aria-labelledby="calendar-heading" className="rounded-lg border border-black/10 bg-white p-5">
      <h2 id="calendar-heading" className="text-sm font-semibold text-ink">
        Add to your calendar
      </h2>
      <p className="mt-1 text-sm text-muted">
        One click, and the wedding day, the day&rsquo;s timeline, and these key dates stay up to date in your calendar.
      </p>

      {status === "loading" && <p className="mt-4 text-sm text-muted">Loading…</p>}
      {status === "error" && <p className="mt-4 text-sm text-red-700">The calendar link isn&rsquo;t available right now.</p>}

      {(status === "ready" || busy) && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void addTo("google")}
            className="inline-flex h-10 items-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-sm font-medium text-[#1F1F1F] transition-colors hover:bg-[#F8FAFF] disabled:opacity-60"
          >
            <GoogleG />
            Add to Google Calendar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void addTo("apple")}
            className="inline-flex h-10 items-center gap-2.5 rounded-full bg-black px-4 text-sm font-medium text-white transition-opacity hover:opacity-85 disabled:opacity-60"
          >
            <CalendarIcon />
            Add to Apple Calendar
          </button>
        </div>
      )}

      {feed && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted hover:text-ink">Outlook or another app? Use the link</summary>
          <div className="mt-3 flex flex-col gap-3">
            <label className="block">
              <span className="sr-only">Calendar link</span>
              <input
                readOnly
                value={feed.url}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-md border border-black/15 bg-surface-alt px-3 py-2 font-mono text-xs text-ink"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={copy} className="rounded-full px-4 py-2 text-sm font-medium text-ink ring-1 ring-black/15 hover:bg-black/5">
                {copied ? "Copied" : "Copy link"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (confirm("Make a new link? The old one stops working, so calendars subscribed to it stop updating.")) void call("POST");
                }}
                className="rounded-full px-3 py-2 text-sm font-medium text-muted hover:text-ink disabled:opacity-50"
              >
                Reset link
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (confirm("Turn off the calendar link? Subscribed calendars stop updating.")) void call("DELETE");
                }}
                className="rounded-full px-3 py-2 text-sm font-medium text-muted hover:text-red-700 disabled:opacity-50"
              >
                Turn off
              </button>
            </div>
            <p className="text-xs text-muted">
              Anyone with this link can see the schedule, so share it only with people you trust. If it gets out, reset it.
            </p>
          </div>
        </details>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}

function CalendarIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}
