import { BASE_PATH } from "./portal";

// Auth.js merges these overrides with its per-cookie defaults (including PKCE lifetime).
export function portalCookies() {
  const secure = process.env.AUTH_URL?.startsWith("https://") ?? false;
  const cookie = (suffix: string) => ({
    name: `${secure ? "__Secure-" : ""}client-portal.${suffix}`,
    options: { path: BASE_PATH, secure, httpOnly: true, sameSite: "lax" as const },
  });
  return {
    sessionToken: cookie("session-token"),
    callbackUrl: cookie("callback-url"),
    csrfToken: cookie("csrf-token"),
    pkceCodeVerifier: cookie("pkce.code_verifier"),
    state: cookie("state"),
    nonce: cookie("nonce"),
    webauthnChallenge: cookie("challenge"),
  };
}
