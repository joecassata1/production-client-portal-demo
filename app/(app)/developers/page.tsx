import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { Container } from "@/components/ui/Container";
import { LIMITS } from "@/lib/api/route";
import { listFiles } from "@/lib/services/files";
import { listInvoices } from "@/lib/services/invoices";
import { listProjects } from "@/lib/services/projects";
import { listMilestones } from "@/lib/services/timeline";
import { ApiExplorer } from "./ApiExplorer";
import { operations, specInfo } from "./_spec";

export const metadata = { title: "API reference" };

/**
 * The API reference, generated from the OpenAPI spec, with a "Try it" panel
 * on every operation. Calls go from the browser with your session cookie
 * (or a token you paste), so you only ever reach what you're allowed to.
 */
export default async function DevelopersPage() {
  const actor = await requireAdmin();

  // Prefill path parameters with ids this viewer can actually reach.
  const project = (await listProjects(actor))[0];
  const [invoices, milestones, files] = project
    ? await Promise.all([
        listInvoices(actor, project.id),
        listMilestones(actor, project.id),
        listFiles(actor, project.id),
      ])
    : [[], [], []];
  const defaults: Record<string, string> = {
    projectId: project?.id ?? "",
    invoiceId: invoices[0]?.id ?? "",
    milestoneId: milestones[0]?.id ?? "",
    fileId: files[0]?.id ?? "",
  };

  return (
    <Container className="py-10 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-[0.3em] text-gold-600">Developers</p>
      <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-ink md:text-4xl">{specInfo.title}</h1>
      <p className="mt-3 max-w-3xl text-base text-ink-soft">
        This page documents the portal’s REST API with OpenAPI and explains API tokens and outgoing webhooks.
        Booking and accounting tools can use the API to read and update the portal automatically.
      </p>
      <p className="mt-2 text-sm text-muted">Version {specInfo.version} · OpenAPI 3.1</p>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <Fact title="Authentication">
          From this page, calls use your portal session. Scripts send{" "}
          <code className="text-ink">Authorization: Bearer &lt;token&gt;</code> with a token from{" "}
          <Link href="/settings/developer" className="font-medium text-brand-700 underline">
            Developer settings
          </Link>
          . A token has your permissions, no more.
        </Fact>
        <Fact title="Errors">
          Always <code className="text-ink">{`{ "error": { "code", "message" } }`}</code>: 400 malformed, 401 not signed in,
          403 not yours, 404 missing, 409 wrong state, 422 invalid (with <code className="text-ink">details</code>), 429
          too many.
        </Fact>
        <Fact title="Rate limits">
          {LIMITS.perIp} requests a minute per IP and {LIMITS.perToken} per token. Every response has{" "}
          <code className="text-ink">X-RateLimit-Remaining</code>; a 429 has <code className="text-ink">Retry-After</code>.
        </Fact>
      </div>
      <p className="mt-4 text-sm text-muted">
        The machine-readable spec is at{" "}
        <a href="/client-portal/api/v1/openapi.json" className="font-medium text-brand-700 underline">
          /client-portal/api/v1/openapi.json
        </a>
        . Everything here is fictional demo data that resets daily.
      </p>

      <ApiExplorer operations={operations()} defaults={defaults} />
    </Container>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>
    </div>
  );
}
