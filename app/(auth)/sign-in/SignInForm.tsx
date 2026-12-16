import { Roboto } from "next/font/google";
import { Button } from "@/components/ui/Button";
import { GoogleG } from "@/components/ui/GoogleG";

const roboto = Roboto({ weight: "500", subsets: ["latin"] });
import { signInWithGoogle } from "./actions";

export function SignInForm({
  initialError,
  demo = false,
}: {
  initialError?: string;
  demo?: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      {initialError && (
        <p className="text-sm font-medium text-red-600" aria-live="polite">
          {demo && initialError === "AccessDenied" ? "Google sign-in failed. You can still explore the demo." : errorMessage(initialError)}
        </p>
      )}
      {demo && (
        // A plain POST: it works before any script loads, and a GET of that URL does nothing.
        <form action="/client-portal/demo-enter" method="post" className="flex justify-center">
          <Button type="submit" size="lg">
            Explore the demo
          </Button>
        </form>
      )}
      <form action={signInWithGoogle} className="flex justify-center">
        {/* Google's branding guidelines: white fill, #747775 outline, the
            colour G, Roboto Medium 14px, #1F1F1F label. */}
        <button
          type="submit"
          className={`${roboto.className} inline-flex h-10 items-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-sm font-medium text-[#1F1F1F] transition-colors hover:bg-[#F8FAFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4285F4] active:bg-[#E8EEF9]`}
        >
          <GoogleG />
          {demo ? "Try real Google sign-in" : "Continue with Google"}
        </button>
      </form>
      {demo && (
        <div className="border-t border-champagne-200 pt-5 text-sm leading-relaxed text-muted">
          <h2 className="font-semibold text-ink">How sign-in and payments work</h2>
          <p className="mt-2">Explore as an admin without an account, or use Google to open the sample client view. We don’t save your Google profile or link your account.</p>
          <p className="mt-2">In Client view, pay a sent invoice with a test card. The portal verifies Stripe’s signature before marking it paid. Switch to Admin and check the Webhook log under Webhooks.</p>
          <a
            className="mt-2 block font-medium text-ink underline underline-offset-2 hover:text-brand-900"
            href="https://github.com/joecassata1/production-client-portal-demo"
            target="_blank"
            rel="noopener noreferrer"
          >
            Source code on GitHub
          </a>
        </div>
      )}
    </div>
  );
}

function errorMessage(code: string): string {
  switch (code) {
    case "AccessDenied":
      return "That Google account isn't on the invite list.";
    case "TooMany":
      return "Too many tries from this network. Wait a few minutes and try again.";
    case "Configuration":
      return "Sign-in is temporarily unavailable. Try again in a moment.";
    default:
      return "Something went wrong. Try again.";
  }
}
