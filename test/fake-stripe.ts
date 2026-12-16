/**
 * The Stripe API client the test suite gets instead of the real one
 * (test/setup.ts mocks stripeClient in services/payments), so no test can reach
 * Stripe. It records Checkout Session requests; `failNext` makes the next
 * call throw like a network error. Webhook signing and verification are not
 * faked: tests sign events with Stripe's own helper.
 */
export const stripeCalls: { checkoutCreate: Record<string, unknown>[] } = { checkoutCreate: [] };
export const stripeFaults = { failNext: false };

export const fakeStripe = {
  checkout: {
    sessions: {
      create: async (params: Record<string, unknown>) => {
        if (stripeFaults.failNext) {
          stripeFaults.failNext = false;
          throw new Error("fake network error");
        }
        stripeCalls.checkoutCreate.push(params);
        const id = `cs_test_fake_${stripeCalls.checkoutCreate.length}`;
        return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
      },
    },
  },
};
