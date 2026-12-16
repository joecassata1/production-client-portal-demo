/**
 * Which URLs may receive webhooks. Checked by the app when an
 * admin registers one, and again by the service before every send.
 *
 * Workers can only reach the public internet, so this isn't the only guard
 * against requests to private networks. It keeps the rules plain: https,
 * a real hostname, no credentials in the URL, never the portal itself.
 */
export function webhookUrlProblem(raw: string, { allowLocal = false } = {}): string | null {
  if (raw.length > 500) return "That URL is too long.";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Enter a full URL, starting with https://.";
  }
  if (url.username || url.password) return "Leave credentials out of the URL; receivers check the signature instead.";
  const host = url.hostname.toLowerCase();
  const local = host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
  if (local) {
    return allowLocal && (url.protocol === "http:" || url.protocol === "https:")
      ? null
      : "Local addresses can't receive webhooks from the portal.";
  }
  if (url.protocol !== "https:") return "Webhook URLs must use https://.";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return "Use a hostname, not an IP address.";
  if (host === "joeycassata.com" || host.endsWith(".joeycassata.com")) return "The portal can't send webhooks to itself.";
  return null;
}
