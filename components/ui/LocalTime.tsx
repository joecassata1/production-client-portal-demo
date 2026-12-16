"use client";

import { formatDate } from "@/lib/format-date";
import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * A timestamp in the viewer's own locale and time zone. The server knows
 * neither, so formatting there and again in the browser renders different
 * text and React reports a hydration mismatch (error #418). Until the page
 * is hydrated this renders the UTC form, invisibly (so the layout doesn't
 * jump), then the local one.
 */
export function LocalTime({ iso, withTime = false }: { iso: string; withTime?: boolean }) {
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return <>{iso}</>;
  return (
    <time dateTime={iso} className={hydrated ? undefined : "invisible"}>
      {formatDate(date, hydrated ? (withTime ? "localTime" : "local") : (withTime ? "utcTime" : "date"))}
    </time>
  );
}
