import Stripe from "stripe";

/**
 * Stripe's library, set up for Workers: fetch for HTTP and WebCrypto
 * (SubtleCrypto) for webhook signatures. Kept in its own module so tests can
 * swap the API client for a fake; signature checks always stay real.
 */

export function stripeClient(secretKey: string): Stripe {
  return new Stripe(secretKey, {
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 1,
    timeout: 10_000,
  });
}

const crypto = Stripe.createSubtleCryptoProvider();

/** Checks the Stripe-Signature header against the raw body, with a 5-minute window against replays. Throws if it doesn't match. */
export function verifyStripeEvent(payload: string, signature: string, webhookSecret: string): Promise<Stripe.Event> {
  return Stripe.webhooks.constructEventAsync(payload, signature, webhookSecret, undefined, crypto);
}
