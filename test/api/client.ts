import type { UserActor } from "@/lib/services/actor";

/**
 * Call the real /api/v1 route handlers in-process, the way Next would:
 * `await api("POST", "/api/v1/projects", { body: {...} })`.
 *
 * Auth: `as` sets the session-cookie user (test/setup.ts mocks lib/session.ts);
 * `token` sends `Authorization: Bearer <token>` through the real token check.
 */

type Loader = () => Promise<Record<string, unknown>>;
const modules = import.meta.glob("/app/api/v1/**/route.ts") as Record<string, Loader>;

/**
 * Every route file as [URL pattern, param names, loader], most specific
 * first. Like Next, a static segment beats a [dynamic] one in the same place
 * (/notifications/read-all before /notifications/[notificationId]).
 */
export const ROUTES = Object.entries(modules)
  .map(([file, load]) => {
    const urlPath = file.replace(/^\/app/, "").replace(/\/route\.ts$/, "");
    const names: string[] = [];
    const pattern = urlPath.replace(/\[(\w+)\]/g, (_, name: string) => {
      names.push(name);
      return "([^/]+)";
    });
    return { urlPath, names, regex: new RegExp(`^${pattern.replace(/\./g, "\\.")}$`), load };
  })
  .sort((a, b) => a.names.length - b.names.length || b.urlPath.length - a.urlPath.length);

export type CallOptions = {
  as?: UserActor | null;
  token?: string;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
};

export type ApiResult = { status: number; body: any; headers: Headers }; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function api(method: string, path: string, opts: CallOptions = {}): Promise<ApiResult> {
  const url = new URL(path, "http://localhost:8788");
  const route = ROUTES.find((r) => r.regex.test(url.pathname));
  if (!route) throw new Error(`No route file matches ${url.pathname}`);
  const handler = (await route.load())[method] as
    | ((req: Request, ctx: { params: Promise<Record<string, string> | undefined> }) => Promise<Response>)
    | undefined;
  if (!handler) return { status: 405, body: null, headers: new Headers() };

  const match = route.regex.exec(url.pathname)!;
  // Like Next: routes without a [segment] get params that resolve to undefined.
  const params = route.names.length
    ? Object.fromEntries(route.names.map((n, i) => [n, decodeURIComponent(match[i + 1])]))
    : undefined;

  (globalThis as { __TEST_SESSION__?: unknown }).__TEST_SESSION__ = opts.as ?? null;
  const headers = new Headers({ "cf-connecting-ip": "203.0.113.7", ...opts.headers });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }

  const res = await handler(new Request(url, { method, headers, body }), { params: Promise.resolve(params) });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (a file download); leave as text.
  }
  return { status: res.status, body: parsed, headers: res.headers };
}
