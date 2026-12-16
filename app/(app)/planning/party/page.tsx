import { redirect } from "next/navigation";
import { getPlanningSheet } from "@/lib/services/planning";
import { resolvePlanningProject } from "../_server";
import { PartyClient } from "./PartyClient";

export default async function WeddingPartyPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const ctx = await resolvePlanningProject(searchParams);
  if (!ctx) redirect("/");

  const { details, weddingParty } = await getPlanningSheet(ctx.actor, ctx.projectId);

  return (
    <section>
      <header className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          Wedding Party
        </h2>
        <p className="mt-2 text-sm text-muted">
          Order top-to-bottom is the order the DJ will announce. Add a special
          title (Maid of Honor, Ring Bearer, etc.) if relevant, and write out
          tricky pronunciations.
        </p>
      </header>

      <PartyClient
        projectId={ctx.projectId}
        announce={details.announceWeddingParty ?? null}
        members={weddingParty}
      />
    </section>
  );
}
