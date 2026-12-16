import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { FilesRpc } from "@/services/files/src/contract";
import type { NotificationsRpc } from "@/services/notifications/src/contract";
import type { PaymentsRpc } from "@/services/payments/src/contract";
import { ServiceError } from "@/lib/services/errors";

/**
 * Calls into the portal's separate Workers over their service bindings
 *. Each service answers expected problems with
 * { ok: false, ... }, so an exception here means the service itself is
 * missing, down, or broken. That becomes one clear 503 for this feature,
 * instead of a broken page: planning, messages, and everything else keep working.
 */

type Services = { PAYMENTS: PaymentsRpc; FILES: FilesRpc; NOTIFICATIONS: NotificationsRpc };

const LABEL: Record<keyof Services, string> = {
  PAYMENTS: "Online payment",
  FILES: "File storage",
  NOTIFICATIONS: "Notification delivery",
};

export function unavailable(name: keyof Services): ServiceError {
  return new ServiceError("UNAVAILABLE", `${LABEL[name]} is unavailable right now. Try again in a few minutes.`);
}

export async function callService<K extends keyof Services, T>(name: K, call: (service: Services[K]) => Promise<T>): Promise<T> {
  const service = (getCloudflareContext().env as unknown as Partial<Services>)[name];
  if (!service) throw unavailable(name);
  try {
    return await call(service);
  } catch (err) {
    console.error(`[${name}] service call failed:`, err instanceof Error ? err.message : err);
    throw unavailable(name);
  }
}
