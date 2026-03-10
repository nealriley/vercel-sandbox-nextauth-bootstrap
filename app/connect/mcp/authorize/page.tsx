/**
 * MCP OAuth consent page.
 *
 * MCP clients redirect here during the authorization flow. The user sees
 * a consent form showing the client's details and grants (or denies) access.
 *
 * This page is reached at:
 *   GET /connect/mcp/authorize?client_id=...&redirect_uri=...&...
 *
 * After the user clicks "Approve", the form POSTs to /api/mcp/oauth/authorize
 * which issues an authorization code and redirects back to the client.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { requireWebsiteUser } from "@/auth";
import { McpOAuthError, validateMcpAuthorizationRequest } from "@/lib/mcp-auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Authorize MCP Client — Sandbox Service",
};

async function buildFakeRequest(searchParams: Record<string, string | string[] | undefined>) {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
  const url = new URL(`${protocol}://${host}/connect/mcp/authorize`);
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") url.searchParams.set(key, value);
  }
  return new Request(url);
}

function callbackPath(searchParams: Record<string, string | string[] | undefined>) {
  const url = new URL("https://placeholder/connect/mcp/authorize");
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") url.searchParams.set(key, value);
  }
  return url.pathname + url.search;
}

export default async function McpAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const hasOAuthRequest = typeof params.client_id === "string";

  if (!hasOAuthRequest) {
    await requireWebsiteUser("/connect/mcp/authorize");
    return (
      <div style={{ maxWidth: 480 }}>
        <div className="page-heading">
          <h1>MCP Authorization</h1>
          <p>This page handles OAuth 2.0 consent for MCP clients.</p>
        </div>
        <div className="card">
          <p style={{ color: "var(--color-text-muted)" }}>
            No pending authorization request. Start the OAuth flow from your
            MCP client, then approve it here.
          </p>
        </div>
      </div>
    );
  }

  const request = await buildFakeRequest(params);
  let authorizationRequest;
  try {
    authorizationRequest = await validateMcpAuthorizationRequest(request, {
      client_id: params.client_id,
      redirect_uri: params.redirect_uri,
      response_type: params.response_type,
      code_challenge: params.code_challenge,
      code_challenge_method: params.code_challenge_method,
      state: params.state,
      scope: params.scope,
      resource: params.resource,
    });
  } catch (error) {
    const message =
      error instanceof McpOAuthError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Invalid authorization request.";
    return (
      <div style={{ maxWidth: 480 }}>
        <div className="page-heading">
          <h1>Authorization failed</h1>
        </div>
        <div className="alert alert--error">{message}</div>
        <div style={{ marginTop: "1rem" }}>
          <Link href="/" className="button button--ghost">
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  await requireWebsiteUser(callbackPath(params));

  return (
    <div style={{ maxWidth: 480 }}>
      <div className="page-heading">
        <h1>Authorize MCP client</h1>
        <p>Review the request before granting access.</p>
      </div>

      <div className="card" style={{ marginBottom: "1rem" }}>
        <div className="card__header">
          <span className="card__title">
            {authorizationRequest.client.client_name ??
              authorizationRequest.client.client_id}
          </span>
        </div>

        <div className="kv-list" style={{ marginBottom: "1.25rem" }}>
          <div className="kv-list__item">
            <span className="kv-list__key">Client ID</span>
            <span style={{ wordBreak: "break-all" }}>
              {authorizationRequest.client.client_id}
            </span>
          </div>
          <div className="kv-list__item">
            <span className="kv-list__key">Redirect URI</span>
            <span style={{ wordBreak: "break-all" }}>
              {authorizationRequest.redirectUri}
            </span>
          </div>
          <div className="kv-list__item">
            <span className="kv-list__key">Scopes</span>
            <span>{authorizationRequest.scopes.join(" ")}</span>
          </div>
        </div>

        <p style={{ fontSize: 13, color: "var(--color-text-muted)", marginBottom: "1.25rem" }}>
          This client will be able to list blueprints, create sandboxes, read
          sandbox status and files, and stop sandboxes on your behalf.
        </p>

        <form action="/api/mcp/oauth/authorize" method="post">
          <input type="hidden" name="client_id" value={authorizationRequest.client.client_id} />
          <input type="hidden" name="redirect_uri" value={authorizationRequest.redirectUri} />
          <input type="hidden" name="response_type" value="code" />
          <input type="hidden" name="code_challenge" value={authorizationRequest.codeChallenge} />
          <input type="hidden" name="code_challenge_method" value={authorizationRequest.codeChallengeMethod} />
          <input type="hidden" name="scope" value={authorizationRequest.scopes.join(" ")} />
          <input type="hidden" name="resource" value={authorizationRequest.resource} />
          {authorizationRequest.state && (
            <input type="hidden" name="state" value={authorizationRequest.state} />
          )}

          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button
              type="submit"
              name="decision"
              value="deny"
              className="button button--ghost"
            >
              Deny
            </button>
            <button
              type="submit"
              name="decision"
              value="approve"
              className="button button--primary"
            >
              Approve access
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
