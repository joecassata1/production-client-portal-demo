import { redirect } from "next/navigation";
import { getPlanningSheet } from "@/lib/services/planning";
import { resolvePlanningProject } from "../_server";
import { EventsClient } from "./EventsClient";

export default async function EventsAndMusicPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const ctx = await resolvePlanningProject(searchParams);
  if (!ctx) redirect("/");

  const { details, announcements, playlistSongs } = await getPlanningSheet(ctx.actor, ctx.projectId);

  return (
    <section>
      <header className="mb-8">
        <h2 className="text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          Events & Music Requests
        </h2>
        <p className="mt-2 text-sm text-muted">
          DJ questions, the key moments and who&rsquo;s involved, and your
          playlists.
        </p>
      </header>

      <EventsClient
        projectId={ctx.projectId}
        questions={{
          takeAudienceRequests: details.takeAudienceRequests,
          cocktailGenre: details.cocktailGenre,
          receptionGenres: details.receptionGenres,
          announceLastCall: details.announceLastCall,
          announceShuttle: details.announceShuttle,
          shuttleTimes: details.shuttleTimes,
          coupleAnnouncement: details.coupleAnnouncement,
          miscDetails: details.miscDetails,
        }}
        announcements={announcements}
        songs={playlistSongs}
      />
    </section>
  );
}
