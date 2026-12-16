"use client";

import { COMPANY } from "@/lib/portal";
import { useCallback, useEffect, useState } from "react";
import { nextDay, parseClockTime, resolveTimelineMinutes } from "@/lib/ical";

// The shape of GET /client-portal/api/v1/projects/:id/run-of-show (documents/api/openapi.yaml, RunOfShow).
type Song = { title: string; artist: string | null } | null;
type RunOfShow = {
  project: { id: string; title: string; date: string | null; guestCount: number | null };
  venue: { reception: { name: string | null; address: string | null }; ceremony: { name: string | null; address: string | null } | null };
  arrival: { earliest: string | null; dj: string | null };
  timeline: { time: string; event: string; notes: string | null }[];
  moments: { label: string; people: string | null; song: Song; notes: string | null }[];
  ceremony: {
    music: { label: string; song: Song; notes: string | null }[];
    wirelessMic: boolean | null;
    outdoors: boolean | null;
    walkOutOrder: string | null;
    notes: string | null;
  };
  weddingParty: { announce: boolean | null; introductions: { names: string | null; title: string | null; song: Song; notes: string | null }[] };
  music: {
    cocktailGenre: string | null;
    receptionGenres: string | null;
    takeRequests: boolean | null;
    doNotPlay: { title: string; artist: string | null; notes: string | null }[];
    lineDances: string[];
  };
  announcements: { lastCall: boolean | null; shuttle: string | null; fromCouple: string | null };
  contacts: { role: string; name: string | null; phone: string | null; email: string | null }[];
  notes: string[];
};

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: RunOfShow; loadedAt: Date }
  | { kind: "error"; title: string; detail: string };

const TOKEN_SHAPE = /^rsr_[A-Za-z0-9_-]{43}$/;
const SECTIONS = [
  ["timeline", "Timeline"],
  ["moments", "Moments"],
  ["ceremony", "Ceremony"],
  ["party", "Party"],
  ["music", "Music"],
  ["contacts", "Contacts"],
] as const;

const songText = (s: Song) => (s ? `${s.title}${s.artist ? ` · ${s.artist}` : ""}` : null);
const yesNo = (v: boolean | null) => (v === null ? null : v ? "Yes" : "No");
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** On the wedding day (and early morning after midnight), which timeline slot is on now. */
function currentSlot(data: RunOfShow, now: Date): number {
  if (!data.project.date) return -1;
  const today = localDate(now);
  let minutes: number;
  if (today === data.project.date) {
    minutes = now.getHours() * 60 + now.getMinutes();
  } else if (today === nextDay(data.project.date) && now.getHours() < 6) {
    minutes = 24 * 60 + now.getHours() * 60 + now.getMinutes();
  } else {
    return -1;
  }
  const offsets = resolveTimelineMinutes(data.timeline.map((t) => parseClockTime(t.time)));
  let current = -1;
  offsets.forEach((off, i) => {
    if (off !== null && off <= minutes) current = i;
  });
  return current;
}

async function api<T>(path: string, token: string): Promise<{ status: number; body: T }> {
  const res = await fetch(path, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  return { status: res.status, body: (await res.json()) as T };
}

/**
 * The crew view. Reads the crew link from the URL fragment
 * and makes exactly two public API calls: GET /client-portal/api/v1/me (which project is
 * this link for?) and GET /client-portal/api/v1/projects/:id/run-of-show.
 */
export function CrewView() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [now, setNow] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const token = window.location.hash.slice(1);
    if (!TOKEN_SHAPE.test(token)) {
      setState({ kind: "error", title: "This isn't a complete crew link", detail: "Open the full link you were sent. It ends with a long code after the #." });
      return;
    }
    try {
      const me = await api<{ data?: { kind: string; projectId?: string } }>("/client-portal/api/v1/me", token);
      if (me.status === 401) {
        setState({ kind: "error", title: "This crew link has been turned off", detail: `It expired or was revoked. Ask ${COMPANY} for a new one.` });
        return;
      }
      if (me.status !== 200 || me.body.data?.kind !== "crew" || !me.body.data.projectId) throw new Error(`me ${me.status}`);
      const ros = await api<{ data?: RunOfShow }>(`/client-portal/api/v1/projects/${me.body.data.projectId}/run-of-show`, token);
      if (ros.status === 401 || ros.status === 403) {
        setState({ kind: "error", title: "This run-of-show isn't available", detail: `The link was turned off, or the wedding was archived. Ask ${COMPANY} for a new link.` });
        return;
      }
      if (ros.status !== 200 || !ros.body.data) throw new Error(`run-of-show ${ros.status}`);
      setState({ kind: "ready", data: ros.body.data, loadedAt: new Date() });
      setNow(new Date());
    } catch {
      setState((s) =>
        s.kind === "ready" ? s : { kind: "error", title: "Can't reach the portal", detail: "Check the signal and tap Refresh." },
      );
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    // Keep "now" current on the night without refetching.
    const tick = setInterval(() => setNow(new Date()), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(tick);
    };
  }, [load]);

  if (state.kind === "loading") return <p className="px-4 py-16 text-center text-white/60">Loading the run-of-show…</p>;
  if (state.kind === "error") {
    return (
      <main className="mx-auto max-w-md px-5 py-16 text-center">
        <h1 className="text-xl font-semibold text-white">{state.title}</h1>
        <p className="mt-3 text-white/70">{state.detail}</p>
        <button type="button" onClick={() => { setState({ kind: "loading" }); void load(); }} className="mt-6 rounded-full bg-white/10 px-5 py-2.5 text-sm font-medium hover:bg-white/15">
          Refresh
        </button>
      </main>
    );
  }

  const d = state.data;
  const current = now ? currentSlot(d, now) : -1;
  const prettyDate = d.project.date
    ? new Date(`${d.project.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
    : "Date to be set";

  return (
    <main className="mx-auto max-w-xl pb-16">
      <header className="px-4 pb-4 pt-6">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-amber-300/90">Run of show</p>
        <h1 className="mt-1 text-2xl font-semibold text-white">{d.project.title}</h1>
        <p className="mt-1 text-sm text-white/70">{prettyDate}</p>
        <p className="text-sm text-white/70">
          {[d.venue.reception.name, d.venue.reception.address].filter(Boolean).join(", ")}
          {d.project.guestCount ? ` · ${d.project.guestCount} guests` : ""}
        </p>
        {(d.arrival.dj || d.arrival.earliest) && (
          <p className="mt-2 text-sm text-white/90">
            {d.arrival.dj && <>DJ arrival <strong>{d.arrival.dj}</strong></>}
            {d.arrival.dj && d.arrival.earliest && " · "}
            {d.arrival.earliest && <>Venue opens <strong>{d.arrival.earliest}</strong></>}
          </p>
        )}
        <p className="mt-3 flex items-center gap-3 text-xs text-white/50">
          Loaded {state.loadedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
          <button type="button" onClick={() => void load()} className="rounded-full bg-white/10 px-3 py-1 font-medium text-white/80 hover:bg-white/15">
            Refresh
          </button>
        </p>
      </header>

      {current >= 0 && (
        <section aria-label="Now and next" className="mx-4 mb-4 rounded-xl bg-amber-300/10 p-4 ring-1 ring-amber-300/30">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">Now · {d.timeline[current].time}</p>
          <p className="mt-1 text-lg font-semibold text-white">{d.timeline[current].event}</p>
          {d.timeline[current + 1] && (
            <p className="mt-2 text-sm text-white/70">
              Next: {d.timeline[current + 1].time} · {d.timeline[current + 1].event}
            </p>
          )}
        </section>
      )}

      <nav aria-label="Sections" className="sticky top-0 z-10 flex gap-2 overflow-x-auto border-y border-white/10 bg-[#0b0b0f]/95 px-4 py-2 backdrop-blur">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#section-${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: "smooth" }); }} className="shrink-0 rounded-full bg-white/5 px-3 py-1.5 text-sm text-white/80 hover:bg-white/10">
            {label}
          </a>
        ))}
      </nav>

      <Section id="timeline" title="Timeline">
        {d.timeline.length === 0 ? <Empty>No timeline yet.</Empty> : (
          <ol className="divide-y divide-white/10">
            {d.timeline.map((t, i) => (
              <li key={i} className={`flex gap-4 py-3 ${i === current ? "text-amber-200" : ""}`} aria-current={i === current ? "time" : undefined}>
                <span className="w-20 shrink-0 font-mono text-sm tabular-nums text-white/60">{t.time}</span>
                <span className="min-w-0">
                  <span className="block font-medium">{t.event}</span>
                  {t.notes && <span className="block text-sm text-white/60">{t.notes}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section id="moments" title="Moments and songs">
        {d.moments.length === 0 ? <Empty>No announced moments.</Empty> : (
          <ul className="flex flex-col gap-3">
            {d.moments.map((m, i) => (
              <li key={i} className="rounded-lg bg-white/5 p-3">
                <p className="font-semibold text-white">{m.label}</p>
                {m.people && <p className="text-sm text-white/70">{m.people}</p>}
                {m.song && <p className="mt-1 text-base text-amber-200">♪ {songText(m.song)}</p>}
                {m.notes && <p className="mt-1 text-sm text-white/60">{m.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="ceremony" title="Ceremony">
        {d.venue.ceremony && <p className="mb-2 text-sm text-white/70">{[d.venue.ceremony.name, d.venue.ceremony.address].filter(Boolean).join(", ")}</p>}
        <Facts items={[["Wireless mic", yesNo(d.ceremony.wirelessMic)], ["Outdoors", yesNo(d.ceremony.outdoors)], ["Walk-out order", d.ceremony.walkOutOrder]]} />
        {d.ceremony.music.length > 0 && (
          <ul className="mt-2 divide-y divide-white/10">
            {d.ceremony.music.map((c, i) => (
              <li key={i} className="py-2">
                <p className="text-sm text-white/60">{c.label}</p>
                {c.song && <p className="text-amber-200">♪ {songText(c.song)}</p>}
                {c.notes && <p className="text-sm text-white/60">{c.notes}</p>}
              </li>
            ))}
          </ul>
        )}
        {d.ceremony.notes && <p className="mt-2 text-sm text-white/70">{d.ceremony.notes}</p>}
      </Section>

      <Section id="party" title="Wedding party">
        <Facts items={[["Announce the party", yesNo(d.weddingParty.announce)]]} />
        {d.weddingParty.introductions.length === 0 ? <Empty>No introductions listed.</Empty> : (
          <ol className="mt-2 list-decimal divide-y divide-white/10 pl-5">
            {d.weddingParty.introductions.map((m, i) => (
              <li key={i} className="py-2">
                <p className="font-medium">{m.names ?? "Unnamed"}</p>
                {m.title && <p className="text-sm text-white/60">{m.title}</p>}
                {m.song && <p className="text-sm text-amber-200">♪ {songText(m.song)}</p>}
                {m.notes && <p className="text-sm text-white/60">{m.notes}</p>}
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section id="music" title="Music">
        {d.music.doNotPlay.length > 0 && (
          <div className="mb-3 rounded-lg bg-red-500/10 p-3 ring-1 ring-red-400/30">
            <p className="text-sm font-semibold uppercase tracking-wide text-red-300">Do not play</p>
            <ul className="mt-1">
              {d.music.doNotPlay.map((s, i) => (
                <li key={i} className="text-white">
                  {s.title}
                  {s.artist ? ` · ${s.artist}` : ""}
                  {s.notes && <span className="block text-sm text-white/60">{s.notes}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Facts
          items={[
            ["Cocktail hour", d.music.cocktailGenre],
            ["Reception", d.music.receptionGenres],
            ["Take requests", yesNo(d.music.takeRequests)],
            ["Line dances", d.music.lineDances.join(", ") || null],
            ["Announce last call", yesNo(d.announcements.lastCall)],
            ["Shuttle", d.announcements.shuttle],
            ["From the couple", d.announcements.fromCouple],
          ]}
        />
      </Section>

      <Section id="contacts" title="Contacts">
        {d.contacts.length === 0 ? <Empty>No contacts listed.</Empty> : (
          <ul className="flex flex-col gap-3">
            {d.contacts.map((c, i) => (
              <li key={i} className="rounded-lg bg-white/5 p-3">
                <p className="text-xs uppercase tracking-wide text-white/50">{c.role}</p>
                {c.name && <p className="font-medium text-white">{c.name}</p>}
                <p className="mt-1 flex flex-wrap gap-2">
                  {c.phone && (
                    <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="rounded-full bg-emerald-400/15 px-3 py-1.5 text-sm font-medium text-emerald-200">
                      Call {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="break-all rounded-full bg-white/10 px-3 py-1.5 text-sm text-white/80">
                      {c.email}
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
        {d.notes.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-semibold text-white/80">Notes</p>
            {d.notes.map((n, i) => (
              <p key={i} className="mt-1 text-sm text-white/70">
                {n}
              </p>
            ))}
          </div>
        )}
      </Section>

      <p className="px-4 pt-6 text-center text-xs text-white/40">Read-only crew view · {COMPANY}</p>
    </main>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={`section-${id}`} aria-labelledby={`h-${id}`} className="scroll-mt-14 px-4 pt-6">
      <h2 id={`h-${id}`} className="mb-2 text-sm font-semibold uppercase tracking-[0.2em] text-white/50">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Facts({ items }: { items: [string, string | null][] }) {
  const shown = items.filter(([, v]) => v);
  if (shown.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-white/50">{k}</dt>
          <dd className="text-white/90">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-white/50">{children}</p>;
}
