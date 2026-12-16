import { COMPANY } from "@/lib/portal";
import "server-only";

import { adminEmails } from "@/lib/allowlist";
import { prisma } from "@/lib/db";
import { DEMO_ACCOUNTS, DEMO_MARKER_ID, DEMO_TTL_MS, isDemoEmail } from "@/lib/demo";
import { callService } from "@/lib/service-bindings";
import { randomToken } from "@/lib/services/tokens";
import { SECRET_PREFIX } from "@/lib/services/webhooks";

/**
 * Fictional sample data for the public portal demo.
 *
 * resetDemoData() wipes every project and the demo accounts, then rebuilds
 * them. ensureFreshDemoData() calls it when the data is over a day old, so
 * whatever visitors change is gone within 24 hours. No cron job needed.
 * Only the admins named in ADMIN_EMAILS are kept.
 *
 * Everyone and everything here is invented. No real clients.
 *
 * The reset deletes every project, so it runs only on a database stamped
 * `demo` in its Meta table. A Worker variable can be
 * copied into the wrong config; what the database says about itself can't.
 */

const MARKER_ID = DEMO_MARKER_ID; // the Riley & Sam project doubles as the reset timestamp
const DAY = DEMO_TTL_MS;

export async function ensureFreshDemoData(): Promise<void> {
  const marker = await prisma.project.findUnique({ where: { id: MARKER_ID } });
  if (!marker || Date.now() - marker.createdAt.getTime() > DAY) {
    await resetDemoData();
  }
}

function daysFromNow(n: number): Date {
  return new Date(Date.now() + n * DAY);
}

export async function resetDemoData(): Promise<void> {
  const stamp = await prisma.meta.findUnique({ where: { key: "environment" } });
  if (stamp?.value !== "demo") {
    throw new Error(`resetDemoData refused: this database is stamped "${stamp?.value ?? "(nothing)"}", not "demo"`);
  }
  // Purge uploaded file blobs from KV so the
  // free 1 GB KV namespace never fills up across resets. Best-effort so a
  // missing FILES binding in unit tests never blocks the DB reset.
  await callService("FILES", (f) => f.purgeAll()).catch(() => {});
  // Projects cascade to their details, party, itinerary, files, invoices,
  // milestones, messages and memberships (onDelete: Cascade in the schema).
  await prisma.project.deleteMany({});
  // Notifications and calendar links go with their projects and users.
  // Webhook endpoints belong to no project, so they're cleared here; their
  // deliveries and attempts cascade with them.
  await prisma.webhookEndpoint.deleteMany({});
  await prisma.stripeWebhookLog.deleteMany({});
  // Every user goes except the admins named in ADMIN_EMAILS: the demo
  // accounts, anyone a visitor invited, and the Google identities collected
  // while the demo still took Google sign-ins (review F8). Their sessions,
  // Google accounts and API tokens go with them (onDelete: Cascade); so does
  // the search index, whose triggers fire on every cascaded row.
  // ADMIN_EMAILS is lowercased and this match is exact, so an admin stored
  // with capitals is removed too and comes back at their next sign-in.
  await prisma.user.deleteMany({ where: { email: { notIn: adminEmails().filter((e) => !isDemoEmail(e)) } } });
  // Rate-limit counters hold client IPs; drop any whose window ended over an
  // hour ago (the longest window in use is 15 minutes).
  await prisma.rateLimit.deleteMany({ where: { windowStart: { lt: Math.floor(Date.now() / 1000) - 3600 } } });

  const admin = await prisma.user.create({
    data: { email: DEMO_ACCOUNTS.admin, firstName: "Demo", lastName: "Admin", name: "Demo Admin", role: "ADMIN" },
  });
  const client = await prisma.user.create({
    data: { email: DEMO_ACCOUNTS.client, firstName: "Riley", lastName: "Morgan", name: "Riley Morgan", role: "COUPLE" },
  });

  // 1. The couple the "client" demo account belongs to: mid-planning.
  const riley = await prisma.project.create({
    data: {
      id: MARKER_ID,
      title: "Riley & Sam",
      eventDate: daysFromNow(74),
      venueName: "Lakeview Barn",
      venueCity: "Harbor Falls, NY",
      guestCount: 140,
      status: "PLANNING",
      invitedById: admin.id,
      members: { create: { userId: client.id, role: "OWNER" } },
      details: {
        create: {
          weddingDate: daysFromNow(74),
          contactEmail: DEMO_ACCOUNTS.client,
          brideFirstName: "Riley",
          brideLastName: "Morgan",
          groomFirstName: "Sam",
          groomLastName: "Okafor",
          receptionVenueName: "Lakeview Barn",
          receptionVenueAddress: "100 Example Road, Harbor Falls, NY",
          ceremonyVenueName: "Lakeview Barn Garden",
          venueManagerName: "Dana Reyes",
          venueManagerPhone: "(555) 010-2231",
          venueManagerEmail: "events@lakeviewbarn.example",
          photographerName: "Northlight Photo Co.",
          photographerEmail: "hello@northlightphoto.example",
          videographerName: "Reel Moments Films",
          videographerEmail: "book@reelmoments.example",
          guestCount: 140,
          earliestArrival: "2:00 PM",
          djArrival: "2:30 PM",
          linenColor: "WHITE",
          announceWeddingParty: true,
          takeAudienceRequests: true,
          cocktailGenre: "Jazz standards and acoustic covers",
          receptionGenres: "Motown, 2000s pop, and current dance hits",
          announceLastCall: true,
          ceremonyWirelessMic: true,
          ceremonyOutdoors: true,
          generalNotes: "Rain plan: ceremony moves into the barn loft.",
        },
      },
      partyMembers: {
        create: [
          { bridesmaidName: "Jordan Lee", groomsmanName: "Chris Patel", title: "Maid of Honor / Best Man", songName: "Walking on Sunshine", songArtist: "Katrina and the Waves", sortOrder: 0 },
          { bridesmaidName: "Alex Kim", groomsmanName: "Taylor Brooks", sortOrder: 10 },
        ],
      },
      announcements: {
        create: [
          { eventKey: "CUSTOM", customTitle: "Grand Entrance", peopleInvolved: "Riley & Sam", songName: "Crazy in Love", songArtist: "Beyoncé", sortOrder: 0 },
          { eventKey: "FIRST_DANCE", peopleInvolved: "Riley & Sam", songName: "At Last", songArtist: "Etta James", sortOrder: 10 },
          { eventKey: "FATHER_DAUGHTER", peopleInvolved: "Riley and her dad, Mark", songName: "My Girl", songArtist: "The Temptations", sortOrder: 20 },
          { eventKey: "CAKE", songName: "Sugar, Sugar", songArtist: "The Archies", sortOrder: 30 },
          { eventKey: "CUSTOM", customTitle: "Last Dance", peopleInvolved: "Everyone", songName: "Don't Stop Believin'", songArtist: "Journey", notes: "Sparkler exit right after", sortOrder: 40 },
        ],
      },
      playlistSongs: {
        create: [
          { listType: "COCKTAIL_DINNER", songName: "Fly Me to the Moon", songArtist: "Frank Sinatra", sortOrder: 0 },
          { listType: "COCKTAIL_DINNER", songName: "Valerie", songArtist: "Amy Winehouse", sortOrder: 10 },
          { listType: "RECEPTION_PLAYLIST", songName: "September", songArtist: "Earth, Wind & Fire", sortOrder: 0 },
          { listType: "RECEPTION_PLAYLIST", songName: "Mr. Brightside", songArtist: "The Killers", sortOrder: 10 },
          { listType: "RECEPTION_PLAYLIST", songName: "Uptown Funk", songArtist: "Mark Ronson, Bruno Mars", sortOrder: 20 },
          { listType: "DO_NOT_PLAY", songName: "Chicken Dance", notes: "Grandma asked. Please don't.", sortOrder: 0 },
        ],
      },
      itineraryItems: {
        create: [
          { time: "4:30 PM", event: "Ceremony", sortOrder: 0 },
          { time: "5:00 PM", event: "Cocktail hour", sortOrder: 1 },
          { time: "6:00 PM", event: "Grand entrance and first dance", sortOrder: 2 },
          { time: "6:15 PM", event: "Dinner", notes: "Soft background playlist", sortOrder: 3 },
          { time: "7:30 PM", event: "Toasts", sortOrder: 4 },
          { time: "10:45 PM", event: "Last call", sortOrder: 5 },
        ],
      },
      milestones: {
        create: [
          { title: "Contract signed", done: true, sortOrder: 0 },
          { title: "Deposit paid", done: true, sortOrder: 1 },
          { title: "Planning sheet complete", dueAt: daysFromNow(30), sortOrder: 2 },
          { title: "Final walkthrough call", dueAt: daysFromNow(60), sortOrder: 3 },
          { title: "Final balance due", dueAt: daysFromNow(67), sortOrder: 4 },
        ],
      },
      messages: {
        create: [
          { authorId: admin.id, body: "Welcome to your planning portal! Start with the General tab when you get a chance." },
          { authorId: client.id, body: "Thanks! Can we add a slow song for the grandparents' dance?" },
          { authorId: admin.id, body: "Absolutely. Add it on the Events tab and I'll build it into the timeline." },
        ],
      },
    },
  });

  await prisma.invoice.create({
    data: {
      projectId: riley.id, number: 1001, status: "PAID", issuedAt: daysFromNow(-40), dueAt: daysFromNow(-26),
      notes: "Deposit, thank you!",
      lineItems: { create: [{ description: "Retainer (non-refundable)", quantity: 1, unitCents: 50000, sortOrder: 0 }] },
      // Fictional Stripe test-mode records; no real payment behind them.
      payments: {
        create: {
          stripeEventId: "evt_demo_riley_retainer", stripeSessionId: "cs_test_demo_riley_retainer",
          stripePaymentIntentId: "pi_demo_riley_retainer", amountCents: 50000, currency: "usd", outcome: "APPLIED",
          createdAt: daysFromNow(-38),
        },
      },
    },
  });
  const balance = await prisma.invoice.create({
    data: {
      projectId: riley.id, number: 1002, status: "SENT", issuedAt: daysFromNow(-3), dueAt: daysFromNow(67),
      lineItems: {
        create: [
          { description: "Wedding DJ package (6 hours)", quantity: 1, unitCents: 160000, sortOrder: 0 },
          { description: "Ceremony sound system", quantity: 1, unitCents: 25000, sortOrder: 1 },
          { description: "Uplighting (per fixture)", quantity: 12, unitCents: 2500, sortOrder: 2 },
          { description: "Less retainer", quantity: 1, unitCents: -50000, sortOrder: 3 },
        ],
      },
    },
  });

  // 2. A newly booked couple: gives the admin view more than one project.
  await prisma.project.create({
    data: {
      title: "Jamie & Priya",
      eventDate: daysFromNow(190),
      venueName: "The Grand Atrium",
      venueCity: "Example City, NY",
      guestCount: 220,
      status: "BOOKED",
      invitedById: admin.id,
      details: {
        create: {
          receptionVenueName: "The Grand Atrium",
          photographerName: "Golden Hour Photography",
          photographerEmail: "studio@goldenhour.example",
        },
      },
      playlistSongs: {
        create: [
          { listType: "RECEPTION_PLAYLIST", songName: "September", songArtist: "Earth, Wind & Fire", sortOrder: 0 },
          { listType: "RECEPTION_PLAYLIST", songName: "Shut Up and Dance", songArtist: "Walk the Moon", sortOrder: 10 },
        ],
      },
      milestones: { create: [{ title: "Contract signed", done: true, sortOrder: 0 }, { title: "Deposit paid", sortOrder: 1, dueAt: daysFromNow(7) }] },
      invoices: {
        create: [
          {
            number: 1003, status: "DRAFT",
            lineItems: { create: [{ description: "Retainer (non-refundable)", quantity: 1, unitCents: 50000, sortOrder: 0 }] },
          },
          {
            // Paid twice (an old checkout link used again): the second payment is
            // flagged for the admin to refund, the way a real one would be.
            number: 1004, status: "PAID", issuedAt: daysFromNow(-20), dueAt: daysFromNow(-6),
            lineItems: { create: [{ description: "Engagement party DJ (2 hours)", quantity: 1, unitCents: 45000, sortOrder: 0 }] },
            payments: {
              create: [
                {
                  stripeEventId: "evt_demo_jamie_party", stripeSessionId: "cs_test_demo_jamie_party",
                  stripePaymentIntentId: "pi_demo_jamie_party", amountCents: 45000, currency: "usd", outcome: "APPLIED",
                  createdAt: daysFromNow(-12),
                },
                {
                  stripeEventId: "evt_demo_jamie_party_again", stripeSessionId: "cs_test_demo_jamie_party_again",
                  stripePaymentIntentId: "pi_demo_jamie_party_again", amountCents: 45000, currency: "usd", outcome: "NOT_PAYABLE",
                  createdAt: daysFromNow(-11),
                },
              ],
            },
          },
        ],
      },
    },
  });

  // 3. A new inquiry.
  await prisma.project.create({
    data: { title: "Morgan & Casey", eventDate: daysFromNow(300), venueCity: "Lakeside, NY", guestCount: 90, status: "LEAD", invitedById: admin.id },
  });

  // 4. Notifications, written the way the notifications
  // service would have: one unread for each demo account, so the bell has
  // something to show.
  const jamiePaid = await prisma.invoice.findFirstOrThrow({ where: { number: 1004 }, select: { id: true, projectId: true } });
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
  await prisma.notification.createMany({
    data: [
      {
        userId: client.id, projectId: riley.id, type: "invoice.sent", title: "Invoice PC-1002 is ready", body: "Total $1650.00",
        href: `/client-portal/invoices/${balance.id}`, createdAt: daysFromNow(-3),
      },
      {
        userId: client.id, projectId: riley.id, type: "message.created", title: `New message from ${COMPANY}`,
        body: "Absolutely. Add it on the Events tab and I'll build it into the timeline.", href: "/client-portal/messages", readAt: hoursAgo(1), createdAt: hoursAgo(1),
      },
      {
        userId: admin.id, projectId: jamiePaid.projectId, type: "payment.received", title: "Payment received: PC-1004",
        body: "$450.00 from Jamie & Priya, by card (Stripe test mode)", href: `/client-portal/invoices/${jamiePaid.id}`, readAt: daysFromNow(-11), createdAt: daysFromNow(-12),
      },
      {
        userId: admin.id, projectId: riley.id, type: "message.created", title: "New message from Riley Morgan",
        body: "Thanks! Can we add a slow song for the grandparents' dance?", href: `/client-portal/admin/projects/${riley.id}`, createdAt: hoursAgo(2),
      },
    ],
  });

  // 5. An example webhook endpoint, turned off so the demo never calls it,
  // with a delivery log showing a retry that worked. example.com is reserved
  // for documentation.
  const payload = (id: string, type: string, created: Date, data: Record<string, unknown>) => JSON.stringify({ id, type, created: created.toISOString(), data });
  const retryAt = new Date(daysFromNow(-12).getTime() + 60 * 1000);
  await prisma.webhookEndpoint.create({
    data: {
      url: "https://hooks.example.com/portal-bookkeeping",
      description: "Example: bookkeeping sync (turned off in the demo)",
      events: "invoice.sent,payment.received",
      secret: randomToken(SECRET_PREFIX),
      active: false,
      createdById: admin.id,
      createdAt: daysFromNow(-20),
      deliveries: {
        create: [
          {
            eventId: "evt_demo_payment_jamie_party", eventType: "payment.received",
            payload: payload("evt_demo_payment_jamie_party", "payment.received", daysFromNow(-12), { projectId: jamiePaid.projectId, invoiceId: jamiePaid.id, number: "PC-1004", amountCents: 45000 }),
            status: "SUCCEEDED", attempts: 2, lastAttemptAt: retryAt, lastStatusCode: 200, createdAt: daysFromNow(-12),
            attemptLog: {
              create: [
                { attempt: 1, statusCode: 503, error: "HTTP 503", durationMs: 412, createdAt: daysFromNow(-12) },
                { attempt: 2, statusCode: 200, durationMs: 188, createdAt: retryAt },
              ],
            },
          },
          {
            eventId: "evt_demo_invoice_sent_riley_1002", eventType: "invoice.sent",
            payload: payload("evt_demo_invoice_sent_riley_1002", "invoice.sent", daysFromNow(-3), { projectId: riley.id, invoiceId: balance.id, number: "PC-1002", totalCents: 165000 }),
            status: "SUCCEEDED", attempts: 1, lastAttemptAt: daysFromNow(-3), lastStatusCode: 200, createdAt: daysFromNow(-3),
            attemptLog: { create: [{ attempt: 1, statusCode: 200, durationMs: 203, createdAt: daysFromNow(-3) }] },
          },
        ],
      },
    },
  });
}
