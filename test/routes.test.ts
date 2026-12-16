import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const APP = join(__dirname, "..", "app");

// Every URL the portal serves, read from the app directory the way Next.js maps it:
// route groups "(name)" and private folders "_name" add nothing to the path.
function routes(dir = APP): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith("_") ? [] : routes(path);
    if (!/^(page|route)\.tsx?$/.test(entry.name)) return [];
    const url = relative(APP, dir).split(sep).filter((s) => s && !s.startsWith("(")).join("/");
    return ["/" + url];
  });
}

describe("routes", () => {
  it("serves the same pages and API endpoints", () => {
    expect(routes().sort()).toEqual(
      `
  /
  /admin
  /admin/archive
  /admin/messages
  /admin/projects/[id]
  /admin/projects/new
  /admin/webhooks
  /api/auth/[...nextauth]
  /api/v1/calendar/[token]
  /api/v1/crew-links/[crewLinkId]
  /api/v1/files/[fileId]
  /api/v1/files/[fileId]/content
  /api/v1/invoices/[invoiceId]
  /api/v1/invoices/[invoiceId]/checkout
  /api/v1/invoices/[invoiceId]/line-items
  /api/v1/invoices/[invoiceId]/line-items/[lineItemId]
  /api/v1/invoices/[invoiceId]/payments
  /api/v1/me
  /api/v1/milestones/[milestoneId]
  /api/v1/notifications
  /api/v1/notifications/[notificationId]
  /api/v1/notifications/read-all
  /api/v1/openapi.json
  /api/v1/planning/announcements/[announcementId]
  /api/v1/planning/ceremony-music/[entryId]
  /api/v1/planning/itinerary/[itemId]
  /api/v1/planning/line-dances/[lineDanceId]
  /api/v1/planning/playlist-songs/[songId]
  /api/v1/planning/wedding-party/[memberId]
  /api/v1/planning/wedding-party/[memberId]/move
  /api/v1/projects
  /api/v1/projects/[projectId]
  /api/v1/projects/[projectId]/calendar-feed
  /api/v1/projects/[projectId]/crew-links
  /api/v1/projects/[projectId]/files
  /api/v1/projects/[projectId]/invoices
  /api/v1/projects/[projectId]/messages
  /api/v1/projects/[projectId]/planning
  /api/v1/projects/[projectId]/planning/announcements
  /api/v1/projects/[projectId]/planning/ceremony-music
  /api/v1/projects/[projectId]/planning/itinerary
  /api/v1/projects/[projectId]/planning/line-dances
  /api/v1/projects/[projectId]/planning/playlist-songs
  /api/v1/projects/[projectId]/planning/wedding-party
  /api/v1/projects/[projectId]/run-of-show
  /api/v1/projects/[projectId]/timeline
  /api/v1/search
  /api/v1/tokens
  /api/v1/tokens/[tokenId]
  /api/v1/webhook-endpoints
  /api/v1/webhook-endpoints/[endpointId]
  /api/v1/webhook-endpoints/[endpointId]/deliveries
  /api/v1/webhook-endpoints/[endpointId]/test
  /api/v1/webhooks/stripe
  /crew
  /demo-enter
  /developers
  /files
  /invoices
  /invoices/[id]
  /messages
  /planning
  /planning/ceremony
  /planning/events
  /planning/general
  /planning/itinerary
  /planning/line-dances
  /planning/party
  /settings/developer
  /sign-in
  /timeline
`.trim().split(/\s+/).sort(),
    );
  });
});
