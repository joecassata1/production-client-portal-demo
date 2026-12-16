import { WorkerEntrypoint } from "cloudflare:workers";
import type { NotificationsRpc, PortalEvent } from "./contract";
import { notificationsApi, type NotificationsEnv } from "./service";

/**
 * Worker entry for the notifications service. No public URL; the portal
 * reaches it through its NOTIFICATIONS service binding (RPC), and a Cron
 * Trigger runs the scheduled work every 5 minutes.
 */
export default class NotificationsService extends WorkerEntrypoint<NotificationsEnv> implements NotificationsRpc {
  private api() {
    return notificationsApi(this.env, { waitUntil: (work) => this.ctx.waitUntil(work) });
  }
  publish(event: PortalEvent) {
    return this.api().publish(event);
  }
  sendTest(endpointId: string) {
    return this.api().sendTest(endpointId);
  }
  deliverPending() {
    return this.api().deliverPending();
  }
  async scheduled() {
    const result = await this.api().runScheduled();
    console.log(`[notifications] cron: ${result.reminders} reminders, ${JSON.stringify(result.delivery)}`);
  }
  async fetch() {
    return new Response("Not found", { status: 404 });
  }
}
