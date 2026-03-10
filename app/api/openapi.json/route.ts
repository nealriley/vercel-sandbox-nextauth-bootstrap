/**
 * GET /api/openapi.json — OpenAPI 3.1 specification.
 *
 * Consumed by GET /docs/api (Scalar UI).
 */
import { buildOpenApiSpec } from "@/lib/openapi";
import { getBaseUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  try {
    const spec = buildOpenApiSpec(getBaseUrl(req));
    return Response.json(spec, {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch (error) {
    console.error("Failed to build OpenAPI spec:", error);
    return Response.json(
      { error: "Failed to build API specification." },
      { status: 500 }
    );
  }
}
