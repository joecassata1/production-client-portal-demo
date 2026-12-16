import { redirect } from "next/navigation";
import { getPlanningSheet } from "@/lib/services/planning";
import { resolvePlanningProject } from "../_server";
import { CeremonyClient } from "./CeremonyClient";

export default async function CeremonyPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const ctx = await resolvePlanningProject(searchParams);
  if (!ctx) redirect("/");

  const { details, ceremonyMusic } = await getPlanningSheet(ctx.actor, ctx.projectId);

  return (
    <section>
      <header className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          Ceremony
        </h2>
        <p className="mt-2 text-sm text-muted">
          Music for the ceremony plus a few details we need to plan the setup.
          (Ceremony packages only.)
        </p>
      </header>

      <CeremonyClient
        projectId={ctx.projectId}
        questions={{
          ceremonyWalkOutOrder: details.ceremonyWalkOutOrder,
          ceremonyWirelessMic: details.ceremonyWirelessMic,
          ceremonyOutdoors: details.ceremonyOutdoors,
          ceremonyOtherDetails: details.ceremonyOtherDetails,
        }}
        segments={ceremonyMusic}
      />
    </section>
  );
}
