import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { adminInbox } from "@/lib/services/messages";
import { MessageThread } from "../../messages/MessageThread";
import { toMessageRows } from "../../messages/_rows";

export const metadata = { title: "Messages" };

/**
 * Admin inbox: every active wedding's thread, newest activity first, with the
 * selected one (?project=) open beside the list.
 */
export default async function AdminMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const actor = await requireAdmin();
  const { project: requested } = await searchParams;
  const { projects, selected, messages } = await adminInbox(actor, requested);

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight text-ink md:text-4xl">Messages</h1>
      {!selected ? (
        <p className="mt-6 text-sm text-muted">No active weddings yet.</p>
      ) : (
        <div className="mt-8 grid gap-6 md:grid-cols-[260px_1fr]">
          <ul className="flex flex-col gap-1">
            {projects.map((p) => {
              const last = p.messages[0];
              const active = p.id === selected.id;
              return (
                <li key={p.id}>
                  <Link
                    href={`/admin/messages?project=${p.id}`}
                    prefetch
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-xl px-4 py-3 transition-colors ${
                      active ? "bg-white ring-1 ring-brand-200" : "hover:bg-white/60"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-ink">{p.title}</span>
                    <span className="block truncate text-xs text-muted">{last ? last.body : "No messages yet"}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <section aria-label={`Messages with ${selected.title}`} className="rounded-2xl bg-white p-6 ring-1 ring-black/5">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">{selected.title}</h2>
              <Link href={`/admin/projects/${selected.id}`} className="text-sm font-medium text-brand-700 underline">
                View project →
              </Link>
            </div>
            <MessageThread
              key={selected.id}
              projectId={selected.id}
              messages={toMessageRows(messages, actor.userId)}
            />
          </section>
        </div>
      )}
    </div>
  );
}
