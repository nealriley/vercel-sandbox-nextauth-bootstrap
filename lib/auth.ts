/**
 * API key validation for machine clients.
 *
 * Machine clients (non-website, non-MCP) authenticate with:
 *   X-Api-Key: <API_KEY>
 *
 * For MCP clients, use the full OAuth 2.0 flow in mcp-auth.ts instead.
 */
import { isTokenConfigurationError } from "./tokens.js";

/**
 * Validates the X-Api-Key header.
 * Returns null if valid, or an error Response if unauthorized.
 */
export function validateApiKey(req: { headers: Headers }): Response | null {
  const expected = process.env.API_KEY?.trim();

  if (!expected) {
    console.error("API_KEY is not configured");
    return Response.json({ error: "Server misconfigured" }, { status: 500 });
  }

  const provided = req.headers.get("X-Api-Key");
  if (!provided || provided !== expected) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
}

export function tokenConfigurationErrorResponse(error: unknown): Response {
  const message =
    error instanceof Error
      ? error.message
      : "Token signing is not configured correctly.";
  console.error("Token signing misconfigured:", error);
  return Response.json({ error: message }, { status: 500 });
}

export function invalidTokenResponse(
  error: unknown,
  invalidMessage: string
): Response {
  if (isTokenConfigurationError(error)) {
    return tokenConfigurationErrorResponse(error);
  }
  return Response.json({ error: invalidMessage }, { status: 400 });
}
