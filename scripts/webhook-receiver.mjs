#!/usr/bin/env node
/**
 * A reference webhook receiver for the portal's outgoing webhooks.
 * Copy its verify() into whatever receives the events for real.
 *
 *   PORTAL_WEBHOOK_SECRET=rsw_... node scripts/webhook-receiver.mjs [--port 8790] [--fail-first 2]
 *
 * It listens on 127.0.0.1 only, and for each POST:
 *   1. checks Portal-Signature (HMAC-SHA256 of "<t>.<raw body>" with the endpoint's
 *      secret), in constant time, and refuses timestamps over 5 minutes old (400);
 *   2. ignores an event id it has already handled (200, so the sender stops retrying);
 *   3. answers 200.
 *
 * --fail-first N answers 500 to the first N attempts of each event, to watch the
 * retry schedule. Locally the portal can only reach it when WEBHOOKS_ALLOW_LOCAL=1
 * is in both .dev.vars files (the app's, for registering an http://localhost URL,
 * and services/notifications/.dev.vars, for sending to it). Node built-ins only.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};
const port = Number(flag("--port", "8790"));
const failFirst = Number(flag("--fail-first", "0"));
const secret = process.env.PORTAL_WEBHOOK_SECRET;
const TOLERANCE_SEC = 5 * 60;

if (!secret?.startsWith("rsw_")) {
  console.error("Set PORTAL_WEBHOOK_SECRET to the endpoint's signing secret (rsw_...), shown once when you add the endpoint.");
  process.exit(2);
}

/** The whole check. Returns null when the request is genuine, or the reason it isn't. */
export function verify(rawBody, header, key, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header) return "missing Portal-Signature";
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1) return "malformed Portal-Signature";
  if (Math.abs(nowSec - t) > TOLERANCE_SEC) return `timestamp is ${nowSec - t}s old`;
  const expected = createHmac("sha256", key).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "signature doesn't match";
  return null;
}

const handled = new Set();
const attempts = new Map();

createServer((req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8"); // verify the exact bytes, before parsing
    const problem = verify(raw, req.headers["portal-signature"], secret);
    const stamp = new Date().toLocaleTimeString();
    if (problem) {
      console.log(`${stamp}  400  rejected: ${problem}`);
      res.writeHead(400, { "content-type": "text/plain" }).end(problem);
      return;
    }
    const event = JSON.parse(raw);
    const n = (attempts.get(event.id) ?? 0) + 1;
    attempts.set(event.id, n);
    if (handled.has(event.id)) {
      console.log(`${stamp}  200  ${event.type} ${event.id} (duplicate, already handled)`);
      res.writeHead(200).end();
      return;
    }
    if (n <= failFirst) {
      console.log(`${stamp}  500  ${event.type} ${event.id} (attempt ${n}: failing on purpose)`);
      res.writeHead(500).end();
      return;
    }
    handled.add(event.id);
    console.log(`${stamp}  200  ${event.type} ${event.id} (attempt ${n})  ${JSON.stringify(event.data)}`);
    res.writeHead(200).end();
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`Listening on http://localhost:${port}/ (fail first ${failFirst} attempt(s) of each event)`);
});
