import { redirect } from "next/navigation";
import { getPlanningSheet } from "@/lib/services/planning";
import { resolvePlanningProject } from "../_server";
import { ItineraryClient } from "./ItineraryClient";

export default async function ItineraryPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const ctx = await resolvePlanningProject(searchParams);
  if (!ctx) redirect("/");

  const { itinerary } = await getPlanningSheet(ctx.actor, ctx.projectId);

  return (
    <section>
      <header className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          Itinerary
        </h2>
        <p className="mt-2 text-sm text-muted">
          Half-hour slots from 9 AM to midnight. Drag an event (⠿) to another time to move it. Drop in events the DJ needs
          to know about — bridal party intros, toasts, cake cutting, last
          song, etc. Empty slots get ignored.
        </p>
      </header>

      <ItineraryClient
        projectId={ctx.projectId}
        items={itinerary}
      />
    </section>
  );
}
