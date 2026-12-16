/**
 * Only follow links inside the portal. The bell hands a notification's href
 * to router.push, which must never get an arbitrary URL (`javascript:`,
 * another site, or a protocol-relative `//host`). Pure, so the client
 * component and its test both import it (test/safe-href.test.ts).
 */
export const safeHref = (href: string | null) => (href && /^\/client-portal(\/|$)/.test(href) ? href : null);
