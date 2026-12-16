import { NextResponse } from "next/server";
import { createDemoSession, isDemoLoginEnabled } from "@/lib/demo-login";
import { ensureFreshDemoData } from "@/lib/demo-seed";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";

/**
 * Demo only: the "Explore the demo" button posts here.
 * No sign-in stands in front of it: the visitor gets the seeded demo admin,
 * sees sample data, and the header's view switch moves between admin and
 * client.
 *
 * Only POST does the work. A GET changes nothing, so a link, a prefetch or a
 * crawler can never reset the data or mint a session.
 */
// 303, so the browser follows a POST with a GET (a 307 would re-POST to the target).
const toSignIn = (request: Request, error?: string) =>
  NextResponse.redirect(new URL(`/client-portal/sign-in${error ? `?error=${error}` : ""}`, request.url), 303);

export function GET(request: Request) {
  return toSignIn(request);
}

export async function POST(request: Request) {
  if (!isDemoLoginEnabled()) return toSignIn(request);
  // Every entry writes a session row and nothing authenticates first, so cap it per network.
  const limit = await consumeRateLimit(`demo-enter:ip:${clientIp(request.headers)}`, 20, 15 * 60);
  if (!limit.ok) return toSignIn(request, "TooMany");
  await ensureFreshDemoData();
  const ok = await createDemoSession("admin");
  return ok ? NextResponse.redirect(new URL("/client-portal", request.url), 303) : toSignIn(request, "Configuration");
}
