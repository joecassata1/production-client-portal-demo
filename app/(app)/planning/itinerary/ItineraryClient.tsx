"use client";

import { useActionState, useRef, useState } from "react";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useAutoSave } from "../_autosave";
import {
  updateItineraryItem,
  addItineraryItem,
  deleteItineraryItem,
  type ItineraryState,
} from "./actions";

type Item = {
  id: string;
  time: string;
  event: string | null;
  notes: string | null;
};

const initial: ItineraryState = { ok: false };

export function ItineraryClient({
  projectId,
  items,
}: {
  projectId: string;
  items: Item[];
}) {
  const [state, formAction, pending] = useActionState(
    addItineraryItem,
    initial,
  );
  // Local copy so a move shows at once; resynced when the server re-renders.
  const [rows, setRows] = useState(items);
  const [version, setVersion] = useState(0);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropOn, setDropOn] = useState<number | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [synced, setSynced] = useState(items);
  if (items !== synced) {
    setSynced(items);
    setRows(items);
  }

  /**
   * Move slot `from`'s event and notes to slot `to`'s time, and `to`'s to
   * `from`'s. Times stay with their slots; only what happens in them moves.
   */
  async function move(from: number, to: number) {
    if (from === to || to < 0 || to >= rows.length) return;
    const a = rows[from];
    const b = rows[to];
    const next = [...rows];
    next[from] = { ...a, event: b.event, notes: b.notes };
    next[to] = { ...b, event: a.event, notes: a.notes };
    setRows(next);
    setVersion((v) => v + 1); // remount the rows so their inputs show the new values
    setMoveError(null);
    const results = await Promise.all([next[from], next[to]].map((r) => updateItineraryItem(r.id, slotForm(r))));
    if (results.some((r) => !r.ok)) setMoveError("Couldn't move that event. Refresh and try again.");
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="overflow-x-auto rounded-xl bg-brand-50 ring-1 ring-brand-200/60">
        <li className="grid min-w-[640px] grid-cols-[24px_110px_1fr_1fr_auto] gap-3 border-b border-brand-200/60 bg-brand-100 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-brand-700">
          <span aria-hidden></span>
          <span>Time</span>
          <span>Event</span>
          <span>Notes</span>
          <span aria-hidden></span>
        </li>
        {rows.map((it, i) => (
          <ItineraryRow
            key={`${it.id}-${version}`}
            item={it}
            index={i}
            isDragging={dragFrom === i}
            isDropTarget={dropOn === i && dragFrom !== i}
            onDragStart={() => setDragFrom(i)}
            onDragOver={setDropOn}
            onDrop={() => {
              if (dragFrom !== null && dropOn !== null) void move(dragFrom, dropOn);
              setDragFrom(null);
              setDropOn(null);
            }}
            onCancel={() => {
              setDragFrom(null);
              setDropOn(null);
            }}
            onMoveUp={i > 0 ? () => void move(i, i - 1) : undefined}
            onMoveDown={i < rows.length - 1 ? () => void move(i, i + 1) : undefined}
          />
        ))}
      </ul>
      {moveError && <p role="alert" className="-mt-3 text-sm font-medium text-red-600">{moveError}</p>}

      <form
        action={formAction}
        className="grid gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-6 sm:grid-cols-[110px_1fr_1fr_auto] sm:items-end"
      >
        <input type="hidden" name="projectId" value={projectId} />
        <Input label="Time" name="time" required placeholder="e.g. 1:15 AM" />
        <Input label="Event" name="event" />
        <Input label="Notes" name="notes" />
        <Button type="submit" size="md" disabled={pending}>
          {pending ? "Adding…" : "Add slot"}
        </Button>
        {!state.ok && state.message && (
          <p className="sm:col-span-4 text-sm font-medium text-red-600">
            {state.message}
          </p>
        )}
      </form>
    </div>
  );
}

function slotForm(item: Item): FormData {
  const f = new FormData();
  f.set("time", item.time);
  f.set("event", item.event ?? "");
  f.set("notes", item.notes ?? "");
  return f;
}

/** The slot index under a screen point, from the rows' data-slot attribute. */
function slotAt(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest("[data-slot]");
  return el ? Number(el.getAttribute("data-slot")) : null;
}

function ItineraryRow({
  item,
  index,
  isDragging,
  isDropTarget,
  onDragStart,
  onDragOver,
  onDrop,
  onCancel,
  onMoveUp,
  onMoveDown,
}: {
  item: Item;
  index: number;
  isDragging: boolean;
  isDropTarget: boolean;
  onDragStart: () => void;
  onDragOver: (slot: number | null) => void;
  onDrop: () => void;
  onCancel: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const { trigger, flush } = useAutoSave(async () => {
    if (!formRef.current) return;
    return updateItineraryItem(item.id, new FormData(formRef.current));
  }, 800);

  return (
    <li
      data-slot={index}
      className={`border-b border-brand-200/50 last:border-b-0 ${isDropTarget ? "bg-brand-100 outline-2 -outline-offset-2 outline-brand-500" : ""} ${isDragging ? "opacity-50" : ""}`}
    >
      <form
        ref={formRef}
        onChange={trigger}
        onBlur={flush}
        className="grid min-w-[640px] grid-cols-[24px_110px_1fr_1fr_auto] items-center gap-3 px-4 py-2"
      >
        <span
          // Pointer events (not HTML5 drag-and-drop) so dragging works with a
          // finger as well as a mouse. Only the handle drags; inputs stay editable.
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            onDragStart();
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) onDragOver(slotAt(e.clientX, e.clientY));
          }}
          onPointerUp={onDrop}
          onPointerCancel={onCancel}
          title="Drag to another time"
          aria-hidden
          className="cursor-grab touch-none select-none text-center text-lg leading-none text-brand-400 hover:text-brand-700 active:cursor-grabbing"
        >
          ⠿
        </span>
        <input
          name="time"
          defaultValue={item.time}
          className="rounded border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-ink-soft focus:border-brand-500 focus:bg-white focus:outline-none"
        />
        <input
          name="event"
          defaultValue={item.event ?? ""}
          placeholder="—"
          className="rounded border border-transparent bg-transparent px-2 py-1 text-sm text-ink focus:border-brand-500 focus:bg-white focus:outline-none"
        />
        <input
          name="notes"
          defaultValue={item.notes ?? ""}
          placeholder="—"
          className="rounded border border-transparent bg-transparent px-2 py-1 text-sm text-muted focus:border-brand-500 focus:bg-white focus:outline-none"
        />
        <span className="flex items-center gap-1">
          <button type="button" onClick={onMoveUp} disabled={!onMoveUp} aria-label={`Move ${item.event || "this slot"} earlier`} className="rounded px-1 text-muted hover:text-ink disabled:invisible">↑</button>
          <button type="button" onClick={onMoveDown} disabled={!onMoveDown} aria-label={`Move ${item.event || "this slot"} later`} className="rounded px-1 text-muted hover:text-ink disabled:invisible">↓</button>
        <button
          type="button"
          onClick={() => deleteItineraryItem(item.id)}
          className="text-xs font-medium text-muted hover:text-red-600"
        >
          Remove
        </button>
        </span>
      </form>
    </li>
  );
}
