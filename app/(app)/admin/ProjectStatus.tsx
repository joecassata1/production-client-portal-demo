import type { PROJECT_STATUSES } from "@/lib/services/projects";

const colors = {
  LEAD: "bg-champagne-300 text-ink",
  BOOKED: "bg-brand-800 text-white",
  PLANNING: "bg-brand-100 text-brand-800",
  COMPLETED: "bg-ink text-white",
  CANCELED: "bg-muted text-white",
  ARCHIVED: "bg-surface-alt text-muted",
} satisfies Record<(typeof PROJECT_STATUSES)[number] | "ARCHIVED", string>;

export function ProjectStatus({ status }: { status: string }) {
  const style = colors[status as keyof typeof colors] ?? colors.ARCHIVED;
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${style}`}>{status}</span>;
}
