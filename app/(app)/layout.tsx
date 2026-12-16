import { COMPANY } from "@/lib/portal";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, signOut } from "@/lib/auth";
import { NotificationBell } from "./NotificationBell";
import { SearchBox } from "./SearchBox";
import { DemoViewSwitch } from "./DemoViewSwitch";
import { isDemoEmail } from "@/lib/demo";
import { isDemoLoginEnabled } from "@/lib/demo-login";

export const metadata: Metadata = {
  title: { default: "Portal", template: `%s · ${COMPANY} Portal` },
  description: `${COMPANY} client portal.`,
  robots: { index: false, follow: false },
};

const coupleNav = [
  { href: "/planning/general", label: "Planning" },
  { href: "/timeline", label: "Timeline" },
  { href: "/files", label: "Files" },
  { href: "/invoices", label: "Invoices" },
  { href: "/messages", label: "Messages" },
] as const;

const adminNav = [
  { href: "/admin", label: "Admin" },
  { href: "/admin/messages", label: "Messages" },
  { href: "/admin/webhooks", label: "Webhooks" },
  { href: "/developers", label: "Developers" },
] as const;

/**
 * Authenticated portal layout. Wraps everything under
 * app/(app)/* — gated server-side. The unauthenticated
 * sign-in / check-email pages live under app/(auth)/* as a
 * SIBLING route group, so this layout never runs for them (no
 * redirect loop).
 *
 * Chrome matches the marketing refresh: ink header bar with the white
 * logo, section nav, warm champagne page surface.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect("/sign-in");
  }

  const role = session.user.role;
  const isAdmin = role === "ADMIN";
  const showDemoSwitch = isDemoLoginEnabled() && isDemoEmail(session.user.email);

  return (
    <div className="flex min-h-screen flex-col bg-champagne-50">
      <header className="border-b border-white/10 bg-ink text-white print:hidden">
        {showDemoSwitch && (
          <div className="border-b border-white/10 bg-black/30">
            <div className="mx-auto flex h-11 w-full max-w-6xl items-center justify-center gap-3 px-6 md:px-10">
              <span className="text-xs font-semibold uppercase tracking-[0.25em] text-gold-300">Demo</span>
              <DemoViewSwitch current={isAdmin ? "admin" : "client"} />
            </div>
          </div>
        )}
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-6 px-6 md:px-10">
          <div className="flex min-w-0 items-center gap-6">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-3 transition-opacity hover:opacity-80"
              aria-label="Portal home"
            >
              <span className="text-base font-semibold text-white">{COMPANY}</span>
              <span className="hidden text-xs font-semibold uppercase tracking-[0.3em] text-gold-300 sm:inline">
                Portal
              </span>
            </Link>
            <nav className="hidden items-center gap-1 md:flex">
              {(isAdmin ? adminNav : coupleNav).map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  prefetch
                  className="rounded-full px-3 py-1.5 text-sm font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
            <SearchBox showProject={isAdmin} />
            <NotificationBell />
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/client-portal/sign-in" });
              }}
            >
              <button
                type="submit"
                className="whitespace-nowrap text-sm font-medium text-white/70 transition-colors hover:text-white"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
