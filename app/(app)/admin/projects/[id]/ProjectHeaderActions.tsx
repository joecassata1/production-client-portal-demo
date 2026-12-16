"use client";

import { useRef, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { archiveProject, unarchiveProject } from "../../actions";

/**
 * Admin controls for a project: open its planning sheet (as admin, via
 * the ?project= param) and archive/unarchive it.
 */
export function ProjectHeaderActions({
  id,
  title,
  archived,
}: {
  id: string;
  title: string;
  archived: boolean;
}) {
  const [pending, startTransition] = useTransition();

  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button href={`/planning/general?project=${id}`} size="md">
        Open planning sheet
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="md"
        disabled={pending}
        onClick={() => {
          if (archived) startTransition(async () => { await unarchiveProject(id); });
          else dialog.current?.showModal();
        }}
      >
        {pending ? "Working…" : archived ? "Unarchive" : "Archive wedding"}
      </Button>
      {!archived && (
        <dialog
          ref={dialog}
          aria-labelledby="archive-title"
          aria-describedby="archive-warning"
          className="m-auto max-w-md rounded-xl bg-white p-6 text-ink shadow-xl backdrop:bg-black/40"
        >
          <h2 id="archive-title" className="text-xl font-semibold">Archive {title}?</h2>
          <p id="archive-warning" className="mt-3">
            The couple will lose access to their planning workspace until you unarchive it.
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                dialog.current?.close();
                startTransition(async () => { await archiveProject(id); });
              }}
            >
              Archive
            </Button>
          </div>
        </dialog>
      )}
    </div>
  );
}
