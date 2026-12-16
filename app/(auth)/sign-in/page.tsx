import { COMPANY } from "@/lib/portal";
import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { SignInForm } from "./SignInForm";
import { isDemoLoginEnabled } from "@/lib/demo-login";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const demo = isDemoLoginEnabled();
  return (
    <section className="flex min-h-screen items-center py-16">
      <Container width="narrow">
        <div className="mx-auto max-w-md text-center">
          <p className="flex items-center justify-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold-600">
            <span aria-hidden className="h-px w-10 bg-gold-400/60" />
            {COMPANY} · Portal
            <span aria-hidden className="h-px w-10 bg-gold-400/60" />
          </p>
          <h1 className="mt-5 font-display text-3xl font-medium tracking-tight text-ink md:text-4xl">
            {demo ? "Explore the demo" : "Sign in"}
          </h1>
          <p className="mt-4 text-base text-muted">
            {demo
              ? "A working copy of the portal with sample weddings. Nothing in it is real, and it resets every day."
              : `Sign in with the Google account ${COMPANY} invited.`}
          </p>

          <div className="mt-10 rounded-2xl bg-white p-6 text-left ring-1 ring-champagne-200 md:p-8">
            <SignInFormWrapper searchParams={searchParams} demo={demo} />
          </div>
        </div>
      </Container>
    </section>
  );
}

async function SignInFormWrapper({
  searchParams,
  demo,
}: {
  searchParams: Promise<{ error?: string }>;
  demo: boolean;
}) {
  const params = await searchParams;
  return <SignInForm initialError={params.error} demo={demo} />;
}
