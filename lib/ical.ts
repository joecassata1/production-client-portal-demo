import { COMPANY } from "@/lib/portal";
/**
 * A small iCalendar (RFC 5545) writer for the calendar feed.
 * Only what the feed needs: all-day and timed events. The rules that trip
 * calendar apps up are handled here:
 *
 *  - lines end in CRLF;
 *  - lines longer than 75 octets are folded (CRLF + one space), never
 *    splitting a multi-byte character;
 *  - text escapes backslash, semicolon, comma, and newlines.
 */

export type IcsEvent = {
  uid: string;
  summary: string;
  description?: string | null;
  location?: string | null;
  /** An all-day event on this date ("YYYY-MM-DD")... */
  date?: string;
  /** ...or a timed one, in the wedding's local time ("floating": no time zone). */
  start?: { date: string; hour: number; minute: number };
  end?: { date: string; hour: number; minute: number };
};

export function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const encoder = new TextEncoder();

export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + size > limit) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

const compactDate = (date: string) => date.replace(/-/g, "");
const pad = (n: number) => String(n).padStart(2, "0");

export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function buildCalendar(name: string, events: IcsEvent[], now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${COMPANY}//Client Portal//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "X-PUBLISHED-TTL:PT1H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp(now)}`);
    if (e.start) {
      const t = (p: { date: string; hour: number; minute: number }) => `${compactDate(p.date)}T${pad(p.hour)}${pad(p.minute)}00`;
      lines.push(`DTSTART:${t(e.start)}`);
      if (e.end) lines.push(`DTEND:${t(e.end)}`);
    } else if (e.date) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(e.date)}`, `DTEND;VALUE=DATE:${compactDate(nextDay(e.date))}`);
    }
    lines.push(`SUMMARY:${escapeText(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** "4:30 PM" → { hour: 16, minute: 30 }; anything else → null (the slot is left out of the feed). */
export function parseClockTime(text: string): { hour: number; minute: number } | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?[Mm]\.?\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (h < 1 || h > 12 || minute > 59) return null;
  const pm = m[3].toLowerCase() === "p";
  return { hour: (h % 12) + (pm ? 12 : 0), minute };
}

/**
 * Convert an ordered list of clock times into minutes from midnight of the
 * wedding day. Any slot whose clock time is earlier than the first valid slot
 * (such as 12:00 AM or 12:30 AM at the end of a reception) wraps to the next
 * day (+1440), so a reception that ends after midnight isn't placed that morning.
 */
export function resolveTimelineMinutes(times: ({ hour: number; minute: number } | null)[]): (number | null)[] {
  let firstMin: number | null = null;
  return times.map((t) => {
    if (!t) return null;
    const raw = t.hour * 60 + t.minute;
    if (firstMin === null) {
      firstMin = raw;
      return raw;
    }
    return raw < firstMin ? raw + 24 * 60 : raw;
  });
}
