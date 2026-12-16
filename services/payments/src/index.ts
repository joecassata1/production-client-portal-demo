import { WorkerEntrypoint } from "cloudflare:workers";
import type { CheckoutRequest, PaymentsRpc } from "./contract";
import { paymentsApi, type PaymentsEnv } from "./service";

/**
 * Worker entry for the payments service. It has no public URL
 * (workers_dev: false, no routes); the portal reaches it only through its
 * PAYMENTS service binding, calling these methods over RPC.
 */
export default class PaymentsService extends WorkerEntrypoint<PaymentsEnv> implements PaymentsRpc {
  status() {
    return paymentsApi(this.env).status();
  }
  createCheckoutSession(request: CheckoutRequest) {
    return paymentsApi(this.env).createCheckoutSession(request);
  }
  verifyWebhook(payload: string, signature: string | null) {
    return paymentsApi(this.env).verifyWebhook(payload, signature);
  }
  async fetch() {
    return new Response("Not found", { status: 404 });
  }
}
