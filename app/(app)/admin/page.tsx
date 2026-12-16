import { formatDate } from "@/lib/format-date";
import { ProjectStatus } from "./ProjectStatus";
import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { adminListProjects } from "@/lib/services/projects";
import { Button } from "@/components/ui/Button";

export default async function AdminProjectsList() {
  const actor = await requireAdmin();
  const { projects, archivedCount } = await adminListProjects(actor);

  return (
    <section>
      <div className="mb-8 flex items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink md:text-4xl">
            Projects
          </h1>
          <p className="mt-2 text-base text-muted">
            Active weddings.
          </p>
        </div>
        <Button href="/admin/projects/new" size="md">
          New project
        </Button>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-black/15 bg-white p-12 text-center">
          <p className="text-base text-muted">
            No projects yet. Create the first one to get rolling.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-black/5">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/5 bg-surface-alt text-xs font-semibold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-5 py-3">Title</th>
                <th className="px-5 py-3">Event date</th>
                <th className="px-5 py-3">Venue</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Members</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-black/5 last:border-0 hover:bg-surface-alt/50"
                >
                  <td className="px-5 py-4 font-medium text-ink">
                    <Link
                      href={`/admin/projects/${p.id}`}
                      className="hover:underline"
                    >
                      {p.title}
                    </Link>
                  </td>
                  <td className="px-5 py-4 text-ink-soft">
                    {p.eventDate
                      ? formatDate(p.eventDate)
                      : "—"}
                  </td>
                  <td className="px-5 py-4 text-ink-soft">
                    {[p.venueName, p.venueCity].filter(Boolean).join(", ") ||
                      "—"}
                  </td>
                  <td className="px-5 py-4">
                    <ProjectStatus status={p.status} />
                  </td>
                  <td className="px-5 py-4 text-ink-soft">{p._count.members}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="mt-10">
        <h2 className="text-2xl font-semibold text-ink">
          <Link href="/admin/archive" className="hover:underline">Archived weddings →</Link>
        </h2>
        <p className="mt-2 text-muted">{archivedCount ? `${archivedCount} archived` : "None"}</p>
      </section>
    </section>
  );
}
