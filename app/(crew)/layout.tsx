import { COMPANY } from "@/lib/portal";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "Run of show", template: `%s · ${COMPANY} crew` },
  robots: { index: false, follow: false },
  // The token lives in the URL fragment, which is never sent anyway; this
  // also keeps the page's path out of anything the crew taps through to.
  referrer: "no-referrer",
};

export const viewport: Viewport = { themeColor: "#0b0b0f", colorScheme: "dark" };

/**
 * The crew view's own layout: no sign-in and no portal
 * chrome. Dark, because it's read in a dim room on the night.
 */
export default function CrewLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[#0b0b0f] text-white/90 antialiased">{children}</div>;
}
