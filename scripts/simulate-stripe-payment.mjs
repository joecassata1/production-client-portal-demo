#!/usr/bin/env node
/**
 * Pretend Stripe confirmed a payment, against the LOCAL portal only.
 *
 *   node scripts/simulate-stripe-payment.mjs <invoiceId> <amountCents> [--event-id evt_...] [--url http://localhost:8788]
 *
 * Builds a checkout.session.completed event, signs it with STRIPE_WEBHOOK_SECRET
 * from services/payments/.dev.vars (Stripe's own signing helper), and POSTs it to
 * /client-portal/api/v1/webhooks/stripe. Use it to watch the webhook path without a Stripe
 * account; send the same --event-id twice to see the duplicate handling. The real
 * end-to-end check uses the Stripe CLI instead. Refuses any
 * non-localhost URL, so it can't be pointed at the live demo.
 */
import { readFileSync } from "node:fs";
import Stripe from "stripe";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args.splice(i, 2)[1];
};
const base = flag("--url") ?? "http://localhost:8788";
const eventId = flag("--event-id") ?? `evt_local_${Date.now()}`;
const [invoiceId, amount] = args;
if (!invoiceId || !/^\d+$/.test(amount ?? "")) {
  console.error("usage: node scripts/simulate-stripe-payment.mjs <invoiceId> <amountCents> [--event-id evt_...] [--url http://localhost:8788]");
  process.exit(2);
}
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
  console.error(`Refusing ${base}: this only talks to a local portal.`);
  process.exit(2);
}
const VARS = "services/payments/.dev.vars"; // the payments service holds the Stripe secrets
let secret;
try {
  secret = /^STRIPE_WEBHOOK_SECRET=(.+)$/m.exec(readFileSync(VARS, "utf8"))?.[1]?.trim();
} catch {
  // no file yet
}
if (!secret) {
  console.error(`No STRIPE_WEBHOOK_SECRET in ${VARS}.`);
  process.exit(2);
}

const payload = JSON.stringify({
  id: eventId,
  object: "event",
  type: "checkout.session.completed",
  livemode: false,
  created: Math.floor(Date.now() / 1000),
  data: {
    object: {
      id: `cs_test_local_${eventId}`,
      object: "checkout.session",
      amount_total: Number(amount),
      currency: "usd",
      payment_status: "paid",
      payment_intent: `pi_local_${eventId}`,
      client_reference_id: invoiceId,
      metadata: { invoiceId },
    },
  },
});
const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
  payload,
  secret,
  cryptoProvider: Stripe.createSubtleCryptoProvider(),
});
const res = await fetch(`${base}/client-portal/api/v1/webhooks/stripe`, {
  method: "POST",
  headers: { "content-type": "application/json", "stripe-signature": signature },
  body: payload,
});
console.log(res.status, await res.text());
