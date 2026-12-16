import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Container } from "@/components/ui/Container";
import { CalendarSubscribe } from "./CalendarSubscribe";
import { TimelineViews, type TimelineItem } from "./TimelineViews";

export const metadata = { title: "Timeline" };

/**
 * Couple-facing read-only milestone timeline. Admins are redirected to
 * /client-portal/admin (they manage milestones on the project detail page).
 */
export default async function TimelinePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const role = session.user.role;
  if (role === "ADMIN") redirect("/admin");

  const membership = await prisma.projectMember.findFirst({
    where: { userId: session.user.id, project: { archivedAt: null } },
    select: { projectId: true, project: { select: { title: true, eventDate: true } } },
    orderBy: { createdAt: "desc" },
  });
  if (!membership) {
    return (
      <Container className="py-16">
        <p className="text-base text-muted">
          No wedding linked to your account yet.
        </p>
      </Container>
    );
  }

  const milestones = await prisma.milestone.findMany({
    where: { projectId: membership.projectId },
    orderBy: [{ dueAt: "asc" }, { sortOrder: "asc" }],
  });

  const items: TimelineItem[] = milestones.map((m) => ({
    id: m.id,
    title: m.title,
    date: m.dueAt?.toISOString() ?? null,
    done: m.done,
  }));
  const wedding = membership.project.eventDate;
  if (wedding) {
    items.push({ id: "wedding-day", title: "Wedding day", date: wedding.toISOString(), done: false, wedding: true });
  }
  items.sort((a, b) => (a.date ?? "\uffff").localeCompare(b.date ?? "\uffff"));

  return (
    <Container width="narrow" className="py-10 md:py-14">
      <Link
        href="/"
        className="mb-6 inline-flex items-center text-sm font-medium text-muted hover:text-ink"
      >
        ← Dashboard
      </Link>

      <header className="mb-8">
        <p className="text-base font-semibold uppercase tracking-[0.2em] text-brand-600">
          Timeline
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink md:text-4xl">
          {membership.project.title}
        </h1>
        <p className="mt-2 text-sm text-muted">
          Key dates and to-dos on the road to your wedding.
        </p>
      </header>

      {items.length === 0 ? (
        <p className="rounded-md border border-dashed border-black/15 px-4 py-3 text-sm text-muted">
          No milestones yet — we&rsquo;ll add them as your date approaches.
        </p>
      ) : (
        <TimelineViews items={items} />
      )}

      <div className="mt-10">
        <CalendarSubscribe projectId={membership.projectId} />
      </div>
    </Container>
  );
}
