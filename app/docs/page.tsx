/**
 * /docs — Documentation landing page.
 */
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Docs — Sandbox Service" };

const sections = [
  {
    href: "/docs/api",
    title: "API Reference",
    description:
      "Interactive OpenAPI 3.1 reference for the REST API. " +
      "Covers sandbox creation, task polling, and authentication.",
    badge: "REST",
    badgeColor: "#dbeafe",
    badgeText: "#1d4ed8",
  },
  {
    href: "/docs/mcp",
    title: "MCP Server",
    description:
      "All 6 MCP tools documented with parameters and return shapes. " +
      "Includes the OAuth 2.0 connection flow for AI clients.",
    badge: "MCP",
    badgeColor: "#dcfce7",
    badgeText: "#15803d",
  },
];

export default function DocsPage() {
  return (
    <div>
      <div className="page-heading">
        <h1>Documentation</h1>
        <p>API reference and integration guides for the Sandbox Service.</p>
      </div>

      <div className="grid grid--2" style={{ marginBottom: "2rem" }}>
        {sections.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            style={{ textDecoration: "none" }}
          >
            <div
              className="card"
              style={{
                height: "100%",
                cursor: "pointer",
                transition: "border-color 0.15s",
              }}
            >
              <div className="card__header">
                <span className="card__title">{s.title}</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "0.15rem 0.5rem",
                    borderRadius: 999,
                    background: s.badgeColor,
                    color: s.badgeText,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                  }}
                >
                  {s.badge}
                </span>
              </div>
              <p style={{ color: "var(--color-text-muted)", fontSize: 13 }}>
                {s.description}
              </p>
            </div>
          </Link>
        ))}
      </div>

      <hr className="divider" />

      <div className="page-heading">
        <h1 style={{ fontSize: 18 }}>Quick start</h1>
      </div>

      <div className="card" style={{ marginBottom: "1rem" }}>
        <div className="card__header">
          <span className="card__title">Create a sandbox via REST</span>
          <span className="card__meta">X-Api-Key or GitHub session</span>
        </div>
        <pre className="console">{`curl -X POST /api/sandboxes \\
  -H "X-Api-Key: $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"blueprintSlug":"hello-world","runtime":"node24"}'

# Poll until isComplete:
curl /api/tasks/<taskToken from response>
`}</pre>
      </div>

      <div className="card" style={{ marginBottom: "1rem" }}>
        <div className="card__header">
          <span className="card__title">Connect an MCP client</span>
          <span className="card__meta">OAuth 2.0 · PKCE</span>
        </div>
        <p
          style={{
            color: "var(--color-text-muted)",
            fontSize: 13,
            marginBottom: "0.75rem",
          }}
        >
          Point any MCP-compatible client at the server URL. The client will
          auto-discover the OAuth endpoint and prompt you to sign in.
        </p>
        <pre className="console">{`# Claude Desktop / Cursor / etc.
MCP server URL: /api/mcp`}</pre>
        <div style={{ marginTop: "0.75rem" }}>
          <Link href="/connect/mcp/authorize" className="button button--primary">
            Connect now
          </Link>
          <Link
            href="/docs/mcp"
            className="button button--ghost"
            style={{ marginLeft: "0.5rem" }}
          >
            MCP tool reference →
          </Link>
        </div>
      </div>
    </div>
  );
}
