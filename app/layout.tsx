import { COMPANY } from "@/lib/portal";
import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${COMPANY} Portal`, template: `%s · ${COMPANY} Portal` },
  description: "A client portal for wedding DJ and event production clients: planning, files, invoices, messages and timelines.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={instrument.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
