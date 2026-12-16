// Converts the hand-written API spec (documents/api/openapi.yaml) into
// lib/generated/openapi.json, which /api/v1/openapi.json serves and the
// /client-portal/developers page reads. Run by `npm run openapi` and before every
// portal build; test/api/openapi.test.ts fails if the two drift apart.
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";

const src = new URL("../documents/api/openapi.yaml", import.meta.url);
const out = new URL("../lib/generated/openapi.json", import.meta.url);

const spec = parse(readFileSync(src, "utf8"));
writeFileSync(out, JSON.stringify(spec, null, 2) + "\n");
console.log(`openapi: ${Object.keys(spec.paths).length} paths -> lib/generated/openapi.json`);
