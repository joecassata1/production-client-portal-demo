import "server-only";

import { callService } from "@/lib/service-bindings";
import type { PortalEvent } from "@/services/notifications/src/contract";

/**
 * Announce something that happened: the notifications
 * service tells the right people and queues webhooks.
 *
 * Never throws. If the service is down, the action that caused the event
 * (a message, an invoice, a payment) has already succeeded and stays
 * succeeded; only the heads-up is lost, and it's logged.
 */
export async function publishEvent(event: PortalEvent): Promise<void> {
  try {
    await callService("NOTIFICATIONS", (n) => n.publish(event));
  } catch (err) {
    console.error(`[notify] ${event.type} not published: ${(err as Error).message}`);
  }
}
