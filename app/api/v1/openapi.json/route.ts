import spec from "@/lib/generated/openapi.json";

/**
 * GET /api/v1/openapi.json: the API spec, public and static. The source is
 * documents/api/openapi.yaml; `npm run openapi` regenerates the JSON.
 */
export const dynamic = "force-static";

export function GET() {
  return Response.json(spec, { headers: { "Access-Control-Allow-Origin": "*" } });
}
