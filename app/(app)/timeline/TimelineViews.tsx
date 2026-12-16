"use client";

import { formatDate } from "@/lib/format-date";
import { useState } from "react";

export type TimelineItem = { id: string; title: string; date: string | null; done: boolean; wedding?: boolean };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Dates are stored as UTC midnights; key them by their UTC calendar day. */
const dayKey = (iso: string) => iso.slice(0, 10);

/** The couple's timeline as a list or a month calendar. */
export function TimelineViews({ items }: { items: TimelineItem[] }) {
  const [view, setView] = useState<"list" | "calendar">("list");
  return (
    <div>
      <div role="tablist" aria-label="Timeline view" className="mb-6 inline-flex rounded-full bg-black/5 p-1">
        {(["list", "calendar"] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium capitalize transition-colors ${
              view === v ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"
            }`}
          >
            {v}
          </button>
        ))}
      </div>
      {view === "list" ? <ListView items={items} /> : <MonthView items={items} />}
    </div>
  );
}

function ListView({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="relative flex flex-col gap-1 border-l-2 border-brand-200 pl-6">
      {items.map((m) => (
        <li key={m.id} className="relative py-3">
          <span
            className={`absolute -left-[31px] top-4 h-3.5 w-3.5 rounded-full ring-4 ring-surface ${
              m.wedding ? "bg-gold-400" : m.done ? "bg-brand-500" : "bg-brand-200"
            }`}
            aria-hidden
          />
          <p className={`text-sm font-medium ${m.done ? "text-muted line-through" : "text-ink"}`}>{m.title}</p>
          <p className="text-xs text-muted">
            {m.date ? formatDate(m.date) : "Date TBD"}
            {m.done && " · done"}
          </p>
        </li>
      ))}
    </ol>
  );
}

function MonthView({ items }: { items: TimelineItem[] }) {
  const dated = items.filter((i): i is TimelineItem & { date: string } => i.date !== null);
  const today = new Date().toISOString().slice(0, 10);
  // Open on the month of the next thing still to do (else this month).
  const start = dated.find((i) => !i.done && dayKey(i.date) >= today)?.date ?? today;
  const [month, setMonth] = useState(() => ({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 }));

  const byDay = new Map<string, TimelineItem[]>();
  for (const i of dated) byDay.set(dayKey(i.date), [...(byDay.get(dayKey(i.date)) ?? []), i]);

  const first = new Date(Date.UTC(month.y, month.m, 1));
  const daysInMonth = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array<null>(first.getUTCDay()).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const shift = (d: number) => setMonth(({ y, m }) => ({ y: m + d < 0 ? y - 1 : m + d > 11 ? y + 1 : y, m: (m + d + 12) % 12 }));
  const label = first.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const undated = items.filter((i) => !i.date);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button onClick={() => shift(-1)} aria-label="Previous month" className="rounded-full px-3 py-1 text-lg text-muted hover:bg-black/5 hover:text-ink">‹</button>
        <h2 className="text-base font-semibold text-ink" aria-live="polite">{label}</h2>
        <button onClick={() => shift(1)} aria-label="Next month" className="rounded-full px-3 py-1 text-lg text-muted hover:bg-black/5 hover:text-ink">›</button>
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-xl bg-white ring-1 ring-black/10">
        {WEEKDAYS.map((d) => (
          <div key={d} className="border-b border-black/5 py-2 text-center text-xs font-semibold uppercase tracking-wider text-muted">{d}</div>
        ))}
        {cells.map((day, idx) => {
          const key = day ? `${month.y}-${String(month.m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
          const events = key ? byDay.get(key) ?? [] : [];
          return (
            <div key={idx} className={`min-h-20 border-b border-r border-black/5 p-1.5 ${day ? "" : "bg-black/[0.02]"}`}>
              {day && (
                <span className={`text-xs ${key === today ? "inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink font-semibold text-white" : "text-muted"}`}>
                  {day}
                </span>
              )}
              <ul className="mt-1 flex flex-col gap-1">
                {events.map((e) => (
                  <li
                    key={e.id}
                    title={e.title}
                    className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      e.wedding ? "bg-gold-300 text-ink" : e.done ? "bg-black/5 text-muted line-through" : "bg-brand-100 text-brand-700"
                    }`}
                  >
                    {e.title}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {undated.length > 0 && (
        <p className="mt-3 text-xs text-muted">Date TBD: {undated.map((u) => u.title).join(", ")}</p>
      )}
    </div>
  );
}
