/**
 * The notifications service's interface (decisions 004 and 009): what the
 * portal app can call over the NOTIFICATIONS service binding (RPC). Plain
 * types and constants only, so the app can import them without the
 * service's code.
 */

export const EVENT_TYPES = ["message.created", "invoice.sent", "payment.received", "milestone.due"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Who hears about an event. The person who caused it never does. */
export type Audience = "couple" | "admins" | "everyone";

export type PortalEvent = {
  type: EventType;
  projectId: string;
  actorUserId: string | null;
  audience: Audience;
  /** The bell's line, e.g. "New message from Riley". */
  title: string;
  body?: string | null;
  /** Where the notification leads, by the recipient's role. */
  href: { couple: string; admin: string };
  /** The webhook payload's `data`: ids and facts; a receiver can fetch the rest through the API. */
  data: Record<string, string | number | boolean | null>;
};

export type PublishResult = { notified: number; queued: number };

export type DeliveryReport = { attempted: number; succeeded: number; retrying: number; gaveUp: number };

export interface NotificationsRpc {
  /** Tell the right people, and queue a signed delivery for every webhook that wants this event. */
  publish(event: PortalEvent): Promise<PublishResult>;
  /** Queue and send a "ping" to one endpoint, so an admin can check their receiver. */
  sendTest(endpointId: string): Promise<{ ok: true; deliveryId: string } | { ok: false; message: string }>;
  /** Send whatever is due now (the cron does this every 5 minutes; this is "retry now"). */
  deliverPending(): Promise<DeliveryReport>;
}

/** Wait after attempts 1–5; attempt 6 is the last, then the delivery is marked FAILED. */
export const RETRY_AFTER_SEC = [60, 5 * 60, 30 * 60, 2 * 60 * 60, 6 * 60 * 60];
export const MAX_ATTEMPTS = RETRY_AFTER_SEC.length + 1;

/** Demo-wide caps: anyone can be the demo admin, so the demo can't become a request cannon. */
export const WEBHOOK_LIMITS = {
  maxEndpoints: 5,
  maxAttemptsPerDay: 500,
  timeoutMs: 10_000,
};

export const SIGNATURE_HEADER = "Portal-Signature";
