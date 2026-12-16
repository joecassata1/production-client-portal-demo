import { formatDate } from "@/lib/format-date";
import { ProjectStatus } from "../../ProjectStatus";
import { COMPANY } from "@/lib/portal";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/dal";
import { adminGetProjectDetail } from "@/lib/services/projects";
import { InviteCoupleForm } from "./InviteCoupleForm";
import { ProjectHeaderActions } from "./ProjectHeaderActions";
import { PlanningReadOnly } from "../../_PlanningReadOnly";
import { FilesPanel, type FileRow } from "../../../files/FilesPanel";
import { InvoicesPanel, type InvoiceRow } from "../../../invoices/InvoicesPanel";
import { MilestonesPanel, type MilestoneRow } from "../../../timeline/MilestonesPanel";
import { CalendarSubscribe } from "../../../timeline/CalendarSubscribe";
import { CrewLinksPanel } from "./CrewLinksPanel";
import { MessageThread } from "../../../messages/MessageThread";
import { toMessageRows } from "../../../messages/_rows";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireAdmin();
  const { id } = await params;
  const adminUserId = actor.userId;
  const project = await adminGetProjectDetail(actor, id);

  if (!project) notFound();

  const fileRows: FileRow[] = project.files.map((f) => {
    const name = f.uploadedBy
      ? [f.uploadedBy.firstName, f.uploadedBy.lastName]
          .filter(Boolean)
          .join(" ") ||
        (f.uploadedBy.role === "ADMIN" ? COMPANY : f.uploadedBy.email)
      : null;
    return {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      createdAt: f.createdAt.toISOString(),
      uploadedByName: name,
      // Admins can remove any file on the project.
      isMine: true,
    };
  });

  return (
    <section>
      <Link
        href="/admin"
        className="mb-6 inline-flex items-center text-sm font-medium text-muted hover:text-ink"
      >
        ← All projects
      </Link>

      <div className="flex items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink md:text-4xl">
            {project.title}
          </h1>
          <p className="mt-2 text-base text-muted">
            {project.eventDate
              ? formatDate(project.eventDate)
              : "Date TBD"}
            {project.venueName && ` · ${project.venueName}`}
            {project.venueCity && `, ${project.venueCity}`}
          </p>
        </div>
        <ProjectStatus status={project.archivedAt ? "ARCHIVED" : project.status} />
      </div>

      <div className="mt-6">
        <ProjectHeaderActions
          id={project.id}
          title={project.title}
          archived={Boolean(project.archivedAt)}
        />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[2fr_3fr]">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
            Members
          </h2>
          {project.members.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-black/15 bg-white p-4 text-sm text-muted">
              No members yet. Invite the couple →
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-black/5 rounded-lg bg-white ring-1 ring-black/5">
              {project.members.map((m) => (
                <li key={m.id} className="px-4 py-3">
                  <p className="text-sm font-medium text-ink">
                    {[m.user.firstName, m.user.lastName]
                      .filter(Boolean)
                      .join(" ") || m.user.email}
                  </p>
                  <p className="text-xs text-muted">{m.user.email}</p>
                  <p className="mt-1 text-xs text-muted/70">
                    {m.role} ·{" "}
                    {m.user.emailVerified
                      ? "Signed in once"
                      : "Invite pending"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
            Invite a couple
          </h2>
          <div className="mt-4 rounded-lg bg-white p-6 ring-1 ring-black/5">
            <InviteCoupleForm projectId={project.id} />
          </div>
        </div>
      </div>

      <PlanningReadOnly project={project} />

      <div className="mt-14">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
          Files
        </h2>
        <div className="mt-4">
          <FilesPanel projectId={project.id} files={fileRows} />
        </div>
      </div>

      <div className="mt-14">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
          Invoices
        </h2>
        <div className="mt-4">
          <InvoicesPanel
            projectId={project.id}
            invoices={project.invoices.map(
              (inv): InvoiceRow => ({
                id: inv.id,
                number: inv.number,
                status: inv.status,
                stripePaid: inv.payments.some((p) => p.outcome === "APPLIED"),
                paymentsToReview: inv.payments.filter((p) => p.outcome !== "APPLIED").length,
                lineItems: inv.lineItems.map((li) => ({
                  id: li.id,
                  description: li.description,
                  quantity: li.quantity,
                  unitCents: li.unitCents,
                })),
              }),
            )}
          />
        </div>
      </div>

      <div className="mt-14">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
          Timeline
        </h2>
        <div className="mt-4">
          <MilestonesPanel
            projectId={project.id}
            milestones={project.milestones.map(
              (m): MilestoneRow => ({
                id: m.id,
                title: m.title,
                dueAt: m.dueAt ? m.dueAt.toISOString().slice(0, 10) : null,
                done: m.done,
              }),
            )}
          />
        </div>
        <div className="mt-6">
          <CalendarSubscribe projectId={project.id} />
        </div>
        <div className="mt-6">
          <CrewLinksPanel projectId={project.id} />
        </div>
      </div>

      <div className="mt-14 max-w-2xl">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">
          Messages
        </h2>
        <div className="mt-4">
          <MessageThread
            projectId={project.id}
            messages={toMessageRows(project.messages, adminUserId ?? "")}
          />
        </div>
      </div>
    </section>
  );
}
