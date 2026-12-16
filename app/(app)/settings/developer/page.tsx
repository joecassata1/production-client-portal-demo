import Link from "next/link";
import { redirect } from "next/navigation";
import { Container } from "@/components/ui/Container";
import { getSessionActor } from "@/lib/session";
import { listTokens } from "@/lib/services/tokens";
import { TokensPanel } from "./TokensPanel";

export const metadata = { title: "Developer settings" };

/** Personal API tokens: create, see, and revoke them. */
export default async function DeveloperSettingsPage() {
  const actor = await getSessionActor();
  if (!actor) redirect("/sign-in");
  const tokens = await listTokens(actor);

  return (
    <Container width="narrow" className="py-10 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-[0.3em] text-gold-600">Developer settings</p>
      <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-ink md:text-4xl">API tokens</h1>
      <p className="mt-3 text-base leading-relaxed text-muted">
        A token lets a script or another app use the portal&rsquo;s API as you, with your permissions. Send it as{" "}
        <code className="rounded bg-surface-alt px-1.5 py-0.5 text-sm text-ink">Authorization: Bearer &lt;token&gt;</code>.
        {actor.role === "ADMIN" && (
          <>See the <Link href="/developers" className="font-medium text-brand-700 underline">API reference</Link>.</>
        )}
      </p>
      <TokensPanel
        tokens={tokens.map((t) => ({
          id: t.id,
          name: t.name,
          prefix: t.prefix,
          createdAt: t.createdAt.toISOString(),
          expiresAt: t.expiresAt.toISOString(),
          lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
          status: t.status,
        }))}
      />
    </Container>
  );
}
