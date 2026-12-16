/** Calendar dates stay on their UTC day. Local timestamps use the viewer’s clock. */
export function formatDate(value: Date | string, mode: "date" | "local" | "localTime" | "utcTime" = "date") {
  const date = typeof value === "string" ? new Date(value) : value;
  const local = mode === "local" || mode === "localTime";
  const month = (local ? date.getMonth() : date.getUTCMonth()) + 1;
  const day = local ? date.getDate() : date.getUTCDate();
  const year = local ? date.getFullYear() : date.getUTCFullYear();
  const display = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}-${year}`;
  if (mode === "utcTime") return `${display} ${date.toISOString().slice(11, 19)}`;
  if (mode === "localTime") {
    return `${display} ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  }
  return display;
}
