import { redirect } from "next/navigation";
import { getPlanningSheet } from "@/lib/services/planning";
import { resolvePlanningProject } from "../_server";
import { LineDancesClient } from "./LineDancesClient";

export default async function LineDancesPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const ctx = await resolvePlanningProject(searchParams);
  if (!ctx) redirect("/");

  const { lineDances } = await getPlanningSheet(ctx.actor, ctx.projectId);

  return (
    <section>
      <header className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          Line Dances
        </h2>
        <p className="mt-2 text-sm text-muted">
          Toggle the line dances you want — leave everything else off. Add
          your own if we missed any.
        </p>
      </header>

      <LineDancesClient
        projectId={ctx.projectId}
        items={lineDances}
      />
    </section>
  );
}
