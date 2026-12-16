import { formatDate } from "@/lib/format-date";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { dashboardMembership } from "@/lib/services/projects";
import { Container } from "@/components/ui/Container";

const sections = [
  {
    href: "/planning",
    title: "Planning sheet",
    body: "Details for music, events, ceremony and itinerary.",
  },
  {
    href: "/timeline",
    title: "Timeline",
    body: "Milestones between now and the big day.",
  },
  {
    href: "/files",
    title: "Files",
    body: "Contracts, invoices, and shared documents.",
  },
  {
    href: "/invoices",
    title: "Invoices",
    body: "Balances and payment status.",
  },
  {
    href: "/messages",
    title: "Messages",
    body: "Talk to us directly.",
  },
] as const;

export default async function PortalDashboard() {
  const session = await auth();
  const role = session?.user?.role;

  // Admins land in /client-portal/admin instead of seeing the couple view.
  if (role === "ADMIN") {
    redirect("/admin");
  }

  // Couple view: show their project. For v1 we assume one project per
  // couple — pick the most-recently-attached.
  const userId = session?.user?.id;
  const membership = userId ? await dashboardMembership(userId) : null;

  const firstName =
    session?.user?.firstName ??
    session?.user?.name ??
    session?.user?.email;

  return (
    <section className="py-16 md:py-24">
      <Container>
        <p className="flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold-600">
          <span aria-hidden className="h-px w-10 bg-gold-400/60" />
          Welcome
        </p>
        <h1 className="mt-4 font-display text-4xl font-medium tracking-tight text-ink md:text-5xl">
          Hi {firstName}.
        </h1>

        {membership ? (
          <>
            <div className="mt-8 rounded-2xl bg-ink p-6 text-white md:p-8">
              <p className="text-xs font-semibold uppercase tracking-widest text-gold-300">
                Your wedding
              </p>
              <p className="mt-2 font-display text-2xl font-medium tracking-tight md:text-3xl">
                {membership.project.title}
              </p>
              <p className="mt-2 text-base text-white/70">
                {membership.project.eventDate
                  ? formatDate(membership.project.eventDate)
                  : "Date TBD"}
                {membership.project.venueName &&
                  ` · ${membership.project.venueName}`}
              </p>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sections.map((s) => (
                <Link
                  key={s.href}
                  href={s.href}
                  className="group rounded-2xl bg-white p-6 ring-1 ring-champagne-200 transition-shadow hover:shadow-md"
                >
                  <p className="font-display text-lg font-medium tracking-tight text-ink">
                    {s.title}
                    <span
                      aria-hidden
                      className="ml-2 inline-block transition-transform group-hover:translate-x-1"
                    >
                      →
                    </span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    {s.body}
                  </p>
                </Link>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-8 max-w-xl text-lg text-muted">
            Your wedding planning workspace is being set up. We&rsquo;ll email
            you when it&rsquo;s ready.
          </p>
        )}
      </Container>
    </section>
  );
}
