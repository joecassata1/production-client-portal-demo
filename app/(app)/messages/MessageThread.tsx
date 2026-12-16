"use client";

import { useEffect, useOptimistic, useRef, useState } from "react";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { LocalTime } from "@/components/ui/LocalTime";
import { postMessage } from "./actions";

export type MessageRow = {
  id: string;
  body: string;
  category: string;
  createdAt: string; // ISO
  authorName: string | null;
  isMine: boolean;
  sending?: boolean;
};

const CATEGORIES = [
  { value: "GENERAL", label: "General" },
  { value: "MUSIC", label: "Music" },
  { value: "TIMELINE", label: "Timeline" },
  { value: "BILLING", label: "Billing" },
  { value: "LOGISTICS", label: "Logistics" },
] as const;

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.value, c.label]),
);

/**
 * Per-project message thread. Same component drives the couple page
 * (/client-portal/messages) and the admin panel on the project detail page.
 * No real-time — posting revalidates the route. A sent message shows up
 * at once (useOptimistic) and is swapped for the saved one when the
 * server answers; on failure the text goes back in the box.
 * The thread scrolls inside its own container so the compose box stays put.
 */
export function MessageThread({
  projectId,
  messages,
}: {
  projectId: string;
  messages: MessageRow[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("ALL");
  const myName = messages.findLast((m) => m.isMine)?.authorName ?? "You";
  const [shown, addSending] = useOptimistic(
    messages,
    (current, next: { body: string; category: string }) => [
      ...current,
      {
        id: `sending-${current.length}`,
        body: next.body,
        category: next.category,
        createdAt: new Date().toISOString(),
        authorName: myName,
        isMine: true,
        sending: true,
      },
    ],
  );

  const visible = filter === "ALL" ? shown : shown.filter((m) => m.category === filter);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [visible.length]);

  async function send(formData: FormData) {
    const body = String(formData.get("body") ?? "").trim();
    const category = String(formData.get("category") ?? "GENERAL").trim() || "GENERAL";
    if (!body) return;
    setError(null);
    addSending({ body, category });
    formRef.current?.reset();
    const result = await postMessage(projectId, { ok: false }, formData);
    if (!result.ok) {
      setError(result.message ?? "Couldn't send. Try again.");
      const box = formRef.current?.elements.namedItem("body");
      if (box instanceof HTMLTextAreaElement) box.value = body;
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter messages by topic">
        <button
          type="button"
          onClick={() => setFilter("ALL")}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            filter === "ALL"
              ? "bg-ink text-white"
              : "bg-black/5 text-muted hover:bg-black/10 hover:text-ink"
          }`}
        >
          All
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setFilter(c.value)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === c.value
                ? "bg-brand-600 text-white"
                : "bg-black/5 text-muted hover:bg-black/10 hover:text-ink"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-md border border-dashed border-black/15 px-4 py-3 text-sm text-muted">
          {filter === "ALL" ? "No messages yet. Say hello 👋" : `No ${CATEGORY_LABEL[filter]?.toLowerCase() ?? "matching"} messages yet.`}
        </p>
      ) : (
        <ul
          ref={listRef}
          className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto pr-1"
        >
          {visible.map((m) => (
            <li
              key={m.id}
              className={`max-w-[85%] rounded-2xl px-4 py-3 ring-1 ${
                m.isMine
                  ? "self-end bg-brand-500 text-white ring-brand-600/20"
                  : "self-start bg-white text-ink ring-black/5"
              }${m.sending ? " opacity-70" : ""}`}
            >
              {m.category && m.category !== "GENERAL" && (
                <span
                  className={`mb-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    m.isMine ? "bg-white/20 text-white" : "bg-brand-50 text-brand-700"
                  }`}
                >
                  {CATEGORY_LABEL[m.category] ?? m.category}
                </span>
              )}
              <p className="whitespace-pre-wrap text-sm">{m.body}</p>
              <p
                className={`mt-1 text-xs ${
                  m.isMine ? "text-white/70" : "text-muted"
                }`}
              >
                {m.authorName ?? "—"} · {m.sending ? "Sending…" : <LocalTime iso={m.createdAt} withTime />}
              </p>
            </li>
          ))}
        </ul>
      )}

      <form ref={formRef} action={send} className="flex flex-col gap-3">
        <Textarea label="Message" name="body" rows={3} required />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="md">
            Send
          </Button>
          <label className="flex items-center gap-2 text-xs text-muted">
            <span>Topic</span>
            <select
              name="category"
              defaultValue="GENERAL"
              className="rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs font-medium text-ink"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {error && (
            <span role="alert" className="text-sm font-medium text-red-600">
              {error}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
