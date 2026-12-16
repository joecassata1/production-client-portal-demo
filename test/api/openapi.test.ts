import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import generated from "@/lib/generated/openapi.json";
import { api, ROUTES } from "./client";

/**
 * Keeps the hand-written spec honest: it must be well-formed, every $ref
 * must resolve, and it must list exactly the routes and methods that exist.
 * Adding a route without documenting it (or the reverse) fails here.
 */

type Spec = {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, Operation | unknown>>;
  components: Record<string, Record<string, unknown>>;
};
type Operation = { operationId?: string; responses?: Record<string, unknown>; tags?: string[] };

const spec = parse(readFileSync(new URL("../../documents/api/openapi.yaml", import.meta.url), "utf8")) as Spec;
const METHODS = ["get", "post", "put", "patch", "delete"];

function operations() {
  const out: { key: string; op: Operation }[] = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const m of METHODS) if (item[m]) out.push({ key: `${m.toUpperCase()} ${path}`, op: item[m] as Operation });
  }
  return out;
}

describe("openapi.yaml", () => {
  it("is an OpenAPI 3.1 document with the basics", () => {
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBeTruthy();
    expect(spec.info.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Object.keys(spec.paths).length).toBeGreaterThan(0);
  });

  it("gives every operation a unique operationId, a tag, and a success response", () => {
    const ids = new Set<string>();
    for (const { key, op } of operations()) {
      expect(op.operationId, key).toBeTruthy();
      expect(ids.has(op.operationId!), `duplicate ${op.operationId}`).toBe(false);
      ids.add(op.operationId!);
      expect(op.tags?.length, key).toBeGreaterThan(0);
      expect(Object.keys(op.responses ?? {}).some((s) => s.startsWith("2")), key).toBe(true);
    }
  });

  it("has no broken $refs", () => {
    const refs: string[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === "object") {
        for (const [k, v] of Object.entries(node)) {
          if (k === "$ref" && typeof v === "string") refs.push(v);
          else walk(v);
        }
      }
    };
    walk(spec);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      const target = ref
        .replace(/^#\//, "")
        .split("/")
        .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], spec);
      expect(target, ref).toBeDefined();
    }
  });

  it("documents exactly the routes that exist (no drift either way)", async () => {
    const actual: string[] = [];
    for (const r of ROUTES) {
      const mod = await r.load();
      const path = r.urlPath.replace(/\[(\w+)\]/g, "{$1}");
      for (const m of METHODS) if (m.toUpperCase() in mod) actual.push(`${m.toUpperCase()} ${path}`);
    }
    const documented = operations().map((o) => o.key);
    expect(actual.filter((k) => !documented.includes(k)), "routes missing from the spec").toEqual([]);
    expect(documented.filter((k) => !actual.includes(k)), "spec entries with no route").toEqual([]);
  });

  it("the generated JSON matches the YAML (run `npm run openapi` if this fails)", () => {
    expect(generated).toEqual(JSON.parse(JSON.stringify(spec)));
  });

  it("is served publicly at /api/v1/openapi.json", async () => {
    const r = await api("GET", "/api/v1/openapi.json");
    expect(r.status).toBe(200);
    expect(r.body.info.title).toBe(spec.info.title);
  });
});
