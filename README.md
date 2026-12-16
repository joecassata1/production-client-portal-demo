# Production Company Client Portal

A client portal for a wedding DJ and event production company. Couples plan their wedding, share files, pay invoices and message the team in one place. The admin side runs every wedding: projects, invoices, timelines, an inbox, webhooks and crew links.

**Live demo:** https://joeycassata.com/client-portal. Click **Explore the demo**; no account is needed. The demo holds fictional data only and resets every 24 hours. The strip at the top switches between the **Admin view** and the **Client view**.

## What it does

| # | Area | Couple | Admin |
|---|---|---|---|
| 1 | Planning sheet | Six autosaving tabs: general info, wedding party, events and music, ceremony, line dances, itinerary | Read-only view per wedding, or edit on the couple's behalf |
| 2 | Files | Upload and download (10 MB cap; file type checked against the bytes) | The same, per wedding |
| 3 | Invoices | View sent invoices and pay by card (Stripe Checkout, test mode) | Create invoices with line items; move them Draft → Sent → Paid; payments that don't match are flagged for review |
| 4 | Messages | One thread with the team, tagged by category | An inbox across every wedding |
| 5 | Timeline | Milestones in a list or calendar view, plus a private iCal subscription link | Manage milestones |
| 6 | Notifications | An in-app bell | The bell, plus signed outgoing webhooks with retries |
| 7 | Search | Events, songs, vendors and messages, as you type (SQLite FTS5) | The same, across every wedding |
| 8 | Crew view | n/a | Revocable, expiring phone links that show crew the run-of-show |
| 9 | REST API | `/client-portal/api/v1`, 46 endpoints, with personal API tokens and an in-app reference (`/client-portal/developers`) | The same, across every wedding |

## Stack

- **Front end:** Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4
- **Runtime:** Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare)
- **Data:** Cloudflare D1 (SQLite) through Prisma 6 and its D1 adapter; uploaded files in Workers KV
- **Auth:** Auth.js v5. Google OAuth, invite-only, with database sessions. The demo uses one-click sign-in instead
- **Payments:** Stripe Checkout and a signed webhook, test mode only (live keys are refused in code)
- **Tests:** Vitest, running against real local D1 and KV

## Architecture

```
Browser ──> App Worker (Next.js via OpenNext)
              ├─ Auth.js (Google OAuth, invite-only · demo: one-click entry)
              ├─ pages + server actions ─┐
              ├─ /client-portal/api/v1 REST ───────────┴─> lib/services/* (business rules) ─> lib/permissions.ts (every access decision)
              ├─ Prisma ──> D1 (SQLite + FTS5 search index)
              └─ service bindings (RPC) ─┬─> payments Worker ──> Stripe (test mode)
                                         ├─> files Worker ──> Workers KV
                                         └─> notifications Worker ──> outgoing webhooks (signed, retried by a cron)
Stripe ──webhook──> /client-portal/api/v1/webhooks/stripe ──> payments Worker checks the signature ──> invoice marked paid
```

- **One rules layer.** Every read and write goes through `lib/services/*`, which takes an actor and throws typed errors. The REST routes and the server actions are thin adapters over it, so the API and the UI can't drift apart.
- **One permission module.** `lib/permissions.ts` decides all access. Admins see everything; couples see only their own active weddings. A missing record is a 404, someone else's is a 403. Admin pages check the role themselves (`lib/dal.ts`), not only through a layout.
- **Private service Workers.** Payments, files and notifications each run in their own Worker with no public route, reachable only through the app's service bindings. If one is down, only its feature fails, with a clear 503.
- **Money records are permanent.** Database triggers refuse to delete or change a payment outside the demo (`prisma/migrations/0009_payment_permanent.sql`), and a Stripe event is recorded once, keyed on its event id and session id.
- **The demo can't touch real data.** The 24-hour reset runs only on a database stamped `demo` in its `Meta` table, and a test fails if any table escapes the reset.
- **Free-plan only.** Everything runs on the Cloudflare Workers Free plan, where usage over the limits fails instead of billing.

The API spec is [`documents/api/openapi.yaml`](documents/api/openapi.yaml).

## Run it locally

Needs Node 24 (see `.nvmrc`). Wrangler runs everything locally; no Cloudflare account is needed.

```bash
npm ci --ignore-scripts
cp .dev.vars.example .dev.vars                  # then set AUTH_SECRET (openssl rand -base64 32)
npx wrangler d1 migrations apply client-portal-demo --local -c wrangler.portal.jsonc
npx wrangler d1 execute client-portal-demo --local -c wrangler.portal.jsonc \
  --command "INSERT OR IGNORE INTO Meta (key, value) VALUES ('environment', 'demo')"
npm run portal:build
npm run portal:dev                              # app + 3 service Workers on http://localhost:8788
```

Open http://localhost:8788/client-portal/sign-in and click **Explore the demo**. To try payments, copy `services/payments/.dev.vars.example` to `services/payments/.dev.vars` and add Stripe **test** keys. Without them, the Pay button explains that payments aren't set up.

### Checks

```bash
node scripts/portal-smoke.mjs  # while portal:dev is running, then stop it
./scripts/check.sh     # eslint, tsc, tests, Worker build; each must pass
```

## Deploy your own

1. Create a D1 database and a KV namespace in your Cloudflare account. Put their ids, your Google OAuth client id, your domain and your admin emails in `wrangler.portal.jsonc` and `services/*/wrangler.jsonc` (search for `<your-`).
2. Set the secrets: `npx wrangler secret put AUTH_SECRET -c wrangler.portal.jsonc`, the same for `AUTH_GOOGLE_SECRET`, and `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` with `-c services/payments/wrangler.jsonc`.
3. Run `npm run portal:migrate`, stamp the database (the command above, with `--remote`), then run `npm run services:deploy` and `npm run portal:deploy`.

Set `PORTAL_DEMO` only on a demo deployment. A database for real clients is stamped `production`, never `demo`.

## Security

See [SECURITY.md](SECURITY.md) to report a vulnerability. Please don't load-test the hosted demo.

## License

[MIT](LICENSE)
