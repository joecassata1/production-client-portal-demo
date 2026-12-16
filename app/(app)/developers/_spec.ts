import { BASE_PATH } from "@/lib/portal";
import spec from "@/lib/generated/openapi.json";

/**
 * Flattens the OpenAPI document (lib/generated/openapi.json, from
 * documents/api/openapi.yaml) into what the API reference page shows:
 * one entry per operation, with an example JSON body built from its schema.
 */

type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  enum?: unknown[];
  examples?: unknown[];
  default?: unknown;
  oneOf?: Schema[];
  allOf?: Schema[];
  format?: string;
  minimum?: number;
};

type Parameter = { $ref?: string; name: string; in: "path" | "query" | "header"; required?: boolean; description?: string };

export type Operation = {
  id: string;
  method: string;
  path: string;
  tag: string;
  summary: string;
  description: string;
  params: { name: string; in: "path" | "query" | "header"; required: boolean; description: string }[];
  exampleBody: string | null;
  multipart: boolean;
  isPublic: boolean;
};

const root = spec as unknown as {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Schema>; parameters: Record<string, Parameter> };
};

function resolve<T extends { $ref?: string }>(node: T): T {
  if (!node.$ref) return node;
  const parts = node.$ref.replace(/^#\//, "").split("/");
  return parts.reduce<unknown>((n, p) => (n as Record<string, unknown>)[p], root) as T;
}

/** A small, plausible example value for a schema: required fields only. */
function example(schemaRef: Schema, depth = 0): unknown {
  const schema = resolve(schemaRef);
  if (depth > 4) return null;
  if (schema.examples?.length) return schema.examples[0];
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  if (schema.oneOf?.length) return example(schema.oneOf[0], depth + 1);
  if (schema.allOf?.length) return Object.assign({}, ...schema.allOf.map((s) => example(s, depth + 1) as object));
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") : schema.type;
  switch (type) {
    case "object": {
      const out: Record<string, unknown> = {};
      for (const key of schema.required ?? []) out[key] = example(schema.properties?.[key] ?? {}, depth + 1);
      return out;
    }
    case "array":
      return [];
    case "integer":
    case "number":
      return schema.minimum && schema.minimum > 1 ? schema.minimum : 1;
    case "boolean":
      return true;
    case "string":
      return schema.format === "date" ? "2026-12-01" : "Example";
    default:
      return null;
  }
}

export function operations(): Operation[] {
  const out: Operation[] = [];
  for (const [path, item] of Object.entries(root.paths)) {
    const shared = ((item.parameters as Parameter[] | undefined) ?? []).map(resolve);
    for (const method of ["get", "post", "patch", "put", "delete"]) {
      const op = item[method] as
        | {
            operationId: string;
            tags: string[];
            summary: string;
            description?: string;
            parameters?: Parameter[];
            security?: unknown[];
            requestBody?: { content: Record<string, { schema: Schema }> };
          }
        | undefined;
      if (!op) continue;
      const params = [...shared, ...(op.parameters ?? []).map(resolve)].map((p) => ({
        name: p.name,
        in: p.in,
        required: Boolean(p.required),
        description: p.description ?? "",
      }));
      const content = op.requestBody?.content ?? {};
      const json = content["application/json"];
      out.push({
        id: op.operationId,
        method: method.toUpperCase(),
        path: BASE_PATH + path,
        tag: op.tags[0],
        summary: op.summary,
        description: op.description ?? "",
        params,
        exampleBody: json ? JSON.stringify(example(json.schema), null, 2) : null,
        multipart: Boolean(content["multipart/form-data"]),
        isPublic: Array.isArray(op.security) && op.security.length === 0,
      });
    }
  }
  return out;
}

export const specInfo = spec.info;
