import { COMPANY } from "@/lib/portal";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Portal", template: `%s · ${COMPANY} Portal` },
  robots: { index: false, follow: false },
};

/**
 * Unauthenticated portal layout. Wraps sign-in / check-email pages
 * under app/(auth)/*. Deliberately does NOT call auth() —
 * if it did, visiting /client-portal/sign-in unauthenticated would
 * redirect back to /client-portal/sign-in forever.
 */
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-champagne-50">{children}</div>
  );
}
