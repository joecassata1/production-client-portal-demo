import { vi } from "vitest";

/**
 * The app reads its bindings (DB, and the PAYMENTS, FILES, and NOTIFICATIONS services) from
 * OpenNext's per-request context. In tests there's no request, so this hands
 * it the throwaway bindings test/db.ts creates for the current file.
 */
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => {
    const env = (globalThis as { __TEST_ENV__?: unknown }).__TEST_ENV__;
    if (!env) throw new Error("This test touches the database: call setupTestDb() at the top of the file.");
    return { env, ctx: { waitUntil: () => {}, passThroughOnException: () => {} }, cf: {} };
  },
}));

/**
 * The portal session (Auth.js) needs a live Next request. API tests choose
 * the signed-in user through test/api/client.ts instead, which sets this
 * global; bearer tokens still go through the real token check.
 */
vi.mock("@/lib/session", () => ({
  getSessionActor: async () => (globalThis as { __TEST_SESSION__?: unknown }).__TEST_SESSION__ ?? null,
}));

/** Stripe's API is never called from tests (test/fake-stripe.ts); signature checks stay real. */
vi.mock("@/services/payments/src/stripe-client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/payments/src/stripe-client")>();
  const { fakeStripe } = await import("./fake-stripe");
  return { ...real, stripeClient: () => fakeStripe };
});
