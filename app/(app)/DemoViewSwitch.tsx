import { switchDemoView } from "./demo-view-actions";
import type { DemoRole } from "@/lib/demo";

/** Demo only: segmented Admin / Client switch in the portal header. */
export function DemoViewSwitch({ current }: { current: DemoRole }) {
  const views: { role: DemoRole; label: string }[] = [
    { role: "admin", label: "Admin view" },
    { role: "client", label: "Client view" },
  ];
  return (
    <div
      role="group"
      aria-label="Demo view"
      className="flex shrink-0 items-center rounded-full bg-white/10 p-1 ring-1 ring-gold-300/60"
    >
      {views.map(({ role, label }) => (
        <form key={role} action={switchDemoView.bind(null, role)}>
          <button
            type="submit"
            aria-pressed={current === role}
            disabled={current === role}
            className={
              current === role
                ? "whitespace-nowrap rounded-full bg-gold-300 px-3 py-1 text-sm font-semibold text-ink"
                : "whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            }
          >
            {label}
          </button>
        </form>
      ))}
    </div>
  );
}
