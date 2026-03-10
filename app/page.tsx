/**
 * Dashboard — lists the user's sandboxes and provides quick-start info.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { getWebsiteUser, isWebsiteAuthConfigured } from "@/auth";
import { listOwnedSessions } from "@/lib/session-ownership";
import { getAllBlueprints } from "@/lib/blueprints";
import { encodeSessionToken } from "@/lib/tokens";
import type { SessionToken } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard — Sandbox Service" };

function statusBadge(status: string) {
  const cls = `badge badge--${status}`;
  return <span className={cls}>{status}</span>;
}

export default async function DashboardPage() {
  const authConfigured = isWebsiteAuthConfigured();
  const user = authConfigured ? await getWebsiteUser() : null;
  const blueprints = getAllBlueprints();

  if (!user) {
    return (
      <div>
        <div className="page-heading">
          <h1>Sandbox Service</h1>
          <p>Run sandboxes in the cloud, accessible via web or MCP.</p>
        </div>

        <div className="grid grid--2" style={{ marginBottom: "1.5rem" }}>
          <div className="card">
            <div className="card__header">
              <span className="card__title">Web access</span>
              <span className="badge badge--active">GitHub OAuth</span>
            </div>
            <p style={{ fontSize: 13, color: "var(--color-text-muted)", marginBottom: "1rem" }}>
              Sign in with GitHub to create and manage sandboxes from the
              dashboard.
            </p>
            {authConfigured ? (
              <Link href="/signin" className="button button--primary">
                Sign in with GitHub
              </Link>
            ) : (
              <div className="alert alert--error" style={{ fontSize: 12 }}>
                Set AUTH_GITHUB_ID and AUTH_GITHUB_SECRET to enable sign-in.
              </div>
            )}
          </div>

          <div className="card">
            <div className="card__header">
              <span className="card__title">MCP access</span>
              <span className="badge badge--running">OAuth 2.0</span>
            </div>
            <p style={{ fontSize: 13, color: "var(--color-text-muted)", marginBottom: "1rem" }}>
              Connect any MCP-compatible AI client using the server URL below.
              The client handles the OAuth flow automatically.
            </p>
            <Link href="/connect/mcp/authorize" className="button button--ghost">
              Connect client →
            </Link>
          </div>
        </div>

        <div className="card">
          <div className="card__header">
            <span className="card__title">Machine API access</span>
            <span className="card__meta">X-Api-Key</span>
          </div>
          <p style={{ fontSize: 13, color: "var(--color-text-muted)", marginBottom: "0.75rem" }}>
            Server-to-server clients can call the REST API directly using an
            API key header. Set the <code>API_KEY</code> environment variable
            and pass it as <code>X-Api-Key</code>.
          </p>
          <Link href="/docs/api" className="button button--ghost">
            API reference →
          </Link>
        </div>
      </div>
    );
  }

  const owned = await listOwnedSessions(user.id);
  const active = owned.filter((r) => r.status === "active");
  const stopped = owned.filter((r) => r.status === "stopped");

  return (
    <div>
      {/* Header */}
      <div
        className="page-heading"
        style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}
      >
        <div>
          <h1>Dashboard</h1>
          <p>
            {owned.length === 0
              ? "No sandboxes yet."
              : `${active.length} active · ${stopped.length} stopped`}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Link href="/docs" className="button button--ghost">
            Docs
          </Link>
          <Link href="/connect/mcp/authorize" className="button button--ghost">
            Connect MCP
          </Link>
        </div>
      </div>

      {/* Sandbox list */}
      {owned.length === 0 ? (
        <div className="card" style={{ marginBottom: "1.5rem" }}>
          <p style={{ color: "var(--color-text-muted)", fontSize: 13 }}>
            No sandboxes yet. Create one via the{" "}
            <Link href="/docs/api">REST API</Link> or connect an{" "}
            <Link href="/docs/mcp">MCP client</Link>.
          </p>
        </div>
      ) : (
        <div className="grid grid--2" style={{ marginBottom: "1.5rem" }}>
          {owned.map((record) => {
            const token: SessionToken = {
              sessionKey: record.sessionKey,
              sandboxId: record.sandboxId,
              runtime: record.runtime,
              ports: record.ports,
              createdAt: record.createdAt,
              viewToken: record.latestViewToken,
              ownerUserId: record.ownerUserId,
              ownerLogin: record.ownerLogin,
            };
            let sessionToken: string | null = null;
            try {
              sessionToken = encodeSessionToken(token);
            } catch {}

            return (
              <div className="card" key={record.sessionKey}>
                <div className="card__header">
                  <span className="card__title">
                    {record.blueprintSlug ?? "sandbox"}
                  </span>
                  {statusBadge(record.status)}
                </div>
                <div className="kv-list" style={{ marginBottom: "0.75rem" }}>
                  <div className="kv-list__item">
                    <span className="kv-list__key">Sandbox ID</span>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {record.sandboxId}
                    </span>
                  </div>
                  <div className="kv-list__item">
                    <span className="kv-list__key">Runtime</span>
                    <span>{record.runtime}</span>
                  </div>
                  {record.latestPrompt && (
                    <div className="kv-list__item">
                      <span className="kv-list__key">Last task</span>
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          maxWidth: 180,
                        }}
                      >
                        {record.latestPrompt}
                      </span>
                    </div>
                  )}
                  <div className="kv-list__item">
                    <span className="kv-list__key">Created</span>
                    <span>
                      {new Date(record.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <Link
                    href={`/sandboxes/${encodeURIComponent(record.latestViewToken)}`}
                    className="button button--ghost"
                  >
                    View
                  </Link>
                  {sessionToken && record.status === "active" && (
                    <form
                      action={`/api/sandboxes/${encodeURIComponent(sessionToken)}/stop`}
                      method="POST"
                    >
                      <button type="submit" className="button button--danger">
                        Stop
                      </button>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <hr className="divider" />

      {/* Blueprints */}
      <div className="page-heading">
        <h1 style={{ fontSize: 18 }}>Blueprints</h1>
        <p>Available sandbox templates</p>
      </div>

      <div className="grid grid--2">
        {blueprints.map((blueprint) => (
          <div className="card" key={blueprint.slug}>
            <div className="card__header">
              <span className="card__title">{blueprint.name}</span>
              <span
                className="card__meta"
                style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}
              >
                {blueprint.slug}
              </span>
            </div>
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginBottom: "0.5rem" }}>
              {blueprint.description}
            </p>
            <div style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
              Runtimes: {blueprint.supportedRuntimes.join(", ")}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
