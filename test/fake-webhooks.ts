/**
 * What the notifications service gets instead of the network in tests
 * (test/db.ts): a fake receiver that records every webhook request and
 * answers with whatever a test queued (200 by default), a list of the work
 * it deferred with waitUntil, and a clock tests can move forward.
 */
export type SentWebhook = { url: string; headers: Record<string, string>; body: string };

export const webhookRequests: SentWebhook[] = [];
/** Answers for the next requests, in order: an HTTP status, "network-error", or "timeout". */
export const webhookAnswers: (number | "network-error" | "timeout")[] = [];
export const deferredWork: Promise<unknown>[] = [];
export const testClock = { offsetMs: 0 };

export const clockNow = () => Date.now() + testClock.offsetMs;

export async function fakeWebhookFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
  webhookRequests.push({ url: String(input), headers, body: String(init?.body ?? "") });
  const answer = webhookAnswers.shift() ?? 200;
  if (answer === "network-error") throw new TypeError("fetch failed");
  if (answer === "timeout") throw Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });
  return new Response("ok", { status: answer });
}

/** Wait for everything the service deferred (its first delivery attempts). */
export async function settle(): Promise<void> {
  while (deferredWork.length) await deferredWork.shift();
}

export function resetWebhookFakes(): void {
  webhookRequests.length = 0;
  webhookAnswers.length = 0;
  deferredWork.length = 0;
  testClock.offsetMs = 0;
}
