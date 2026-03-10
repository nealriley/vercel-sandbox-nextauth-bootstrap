/**
 * /docs/mcp — MCP server documentation.
 *
 * Describes the MCP OAuth flow, server endpoint, and all available tools.
 */
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "MCP Server — Sandbox Service" };

const MCP_ENDPOINT = "/api/mcp";
const OAUTH_BASE = "/api/mcp/oauth";

interface ToolParam {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

interface Tool {
  name: string;
  description: string;
  params: ToolParam[];
  returns: string;
}

const TOOLS: Tool[] = [
  {
    name: "list_blueprints",
    description:
      "List all sandbox blueprints available to launch. Blueprints define the " +
      "runtime image, setup scripts, and resource limits for a sandbox.",
    params: [],
    returns: "Array of blueprints with slug, name, description, and supported runtimes.",
  },
  {
    name: "list_sandboxes",
    description: "List the authenticated user's owned sandboxes.",
    params: [
      {
        name: "includeStopped",
        type: "boolean",
        required: false,
        description: "Include stopped sandboxes in the result (default: true).",
      },
    ],
    returns: "Array of sandbox records with ID, URL, status, blueprint, runtime, and last prompt.",
  },
  {
    name: "create_sandbox",
    description:
      "Create a new sandbox from a blueprint and launch the initial runner task. " +
      "Returns a taskId to poll with get_sandbox.",
    params: [
      {
        name: "blueprintSlug",
        type: "string",
        required: true,
        description: 'Blueprint slug from list_blueprints (e.g. "hello-world").',
      },
      {
        name: "prompt",
        type: "string",
        required: false,
        description:
          "Initial prompt or instructions for the task runner (max 100 000 chars).",
      },
      {
        name: "runtime",
        type: "string",
        required: false,
        description: 'Runtime override: "node24", "node22", or "python3.13". Defaults to blueprint default.',
      },
    ],
    returns:
      'Task object with sandboxId, taskId (for polling), sandboxUrl, and initial status "accepted".',
  },
  {
    name: "get_sandbox",
    description:
      "Get the current status, console output, and result of an owned sandbox. " +
      "Poll this until isComplete is true.",
    params: [
      {
        name: "sandboxId",
        type: "string",
        required: true,
        description: "Sandbox ID returned by create_sandbox.",
      },
    ],
    returns:
      "Session view with status, phase, result, console output, log entries, and preview URL if available.",
  },
  {
    name: "stop_sandbox",
    description:
      "Immediately stop an owned sandbox. Sandboxes cannot be restarted — use create_sandbox to start a new one.",
    params: [
      {
        name: "sandboxId",
        type: "string",
        required: true,
        description: "Sandbox ID to stop.",
      },
    ],
    returns: 'Confirmation object: { sandboxId, status: "stopped" }.',
  },
  {
    name: "read_sandbox_file",
    description:
      "Read a UTF-8 text file from an active sandbox's filesystem. " +
      "Useful for reading task output, logs, or generated artifacts.",
    params: [
      {
        name: "sandboxId",
        type: "string",
        required: true,
        description: "Sandbox ID that owns the file.",
      },
      {
        name: "path",
        type: "string",
        required: true,
        description: 'Absolute path to the file (e.g. "/sandbox/output.txt").',
      },
    ],
    returns: "File content as a string, with path and sizeBytes metadata.",
  },
];

export default function McpDocsPage() {
  return (
    <div>
      {/* Header */}
      <div className="page-heading">
        <h1>MCP Server</h1>
        <p>
          Connect any MCP-compatible AI client to create and manage sandboxes
          programmatically.
        </p>
      </div>

      {/* Quick connect */}
      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <div className="card__header">
          <span className="card__title">Server endpoint</span>
          <Link href="/connect/mcp/authorize" className="button button--primary">
            Connect client
          </Link>
        </div>
        <div className="kv-list">
          <div className="kv-list__item">
            <span className="kv-list__key">MCP URL</span>
            <code style={{ fontFamily: "var(--font-mono)", fontSize: 13 }}>
              {MCP_ENDPOINT}
            </code>
          </div>
          <div className="kv-list__item">
            <span className="kv-list__key">Transport</span>
            <span>Streamable HTTP (POST)</span>
          </div>
          <div className="kv-list__item">
            <span className="kv-list__key">Auth</span>
            <span>OAuth 2.0 with PKCE</span>
          </div>
        </div>
      </div>

      {/* OAuth flow */}
      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <div className="card__header">
          <span className="card__title">Authentication flow</span>
        </div>
        <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginBottom: "1rem" }}>
          The MCP server uses{" "}
          <strong>OAuth 2.0 with PKCE</strong> and dynamic client registration
          (RFC 7591). Most MCP clients handle this automatically when you
          provide the server URL.
        </p>
        <ol
          style={{
            paddingLeft: "1.25rem",
            fontSize: 13,
            display: "flex",
            flexDirection: "column",
            gap: "0.4rem",
            color: "var(--color-text-muted)",
          }}
        >
          <li>
            Client fetches{" "}
            <code
              style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
            >
              /.well-known/oauth-protected-resource/api/mcp
            </code>{" "}
            to discover the authorization server.
          </li>
          <li>
            Client registers dynamically at{" "}
            <code style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
              {OAUTH_BASE}/register
            </code>
            .
          </li>
          <li>
            User completes the GitHub OAuth consent at{" "}
            <code style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
              {OAUTH_BASE}/authorize
            </code>
            .
          </li>
          <li>
            Client exchanges the authorization code for an access token at{" "}
            <code style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
              {OAUTH_BASE}/token
            </code>
            .
          </li>
          <li>
            Client calls{" "}
            <code style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
              {MCP_ENDPOINT}
            </code>{" "}
            with <code style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>Authorization: Bearer &lt;token&gt;</code>.
          </li>
        </ol>
      </div>

      {/* Tools */}
      <div className="page-heading" style={{ marginTop: "1.5rem" }}>
        <h1 style={{ fontSize: 18 }}>Available tools</h1>
        <p>{TOOLS.length} tools — all require an authenticated MCP session</p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        {TOOLS.map((tool) => (
          <div className="card" key={tool.name}>
            <div className="card__header">
              <code
                className="card__title"
                style={{ fontFamily: "var(--font-mono)", fontSize: 14 }}
              >
                {tool.name}
              </code>
            </div>
            <p
              style={{
                color: "var(--color-text-muted)",
                fontSize: 13,
                marginBottom: tool.params.length > 0 ? "1rem" : 0,
              }}
            >
              {tool.description}
            </p>

            {tool.params.length > 0 && (
              <table
                style={{
                  width: "100%",
                  fontSize: 12,
                  borderCollapse: "collapse",
                  marginBottom: "0.75rem",
                }}
              >
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--color-border)" }}>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "0.25rem 0.5rem 0.25rem 0",
                        color: "var(--color-text-muted)",
                        fontWeight: 500,
                      }}
                    >
                      Parameter
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "0.25rem 0.5rem",
                        color: "var(--color-text-muted)",
                        fontWeight: 500,
                      }}
                    >
                      Type
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "0.25rem 0.5rem",
                        color: "var(--color-text-muted)",
                        fontWeight: 500,
                      }}
                    >
                      Required
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "0.25rem 0",
                        color: "var(--color-text-muted)",
                        fontWeight: 500,
                      }}
                    >
                      Description
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tool.params.map((p) => (
                    <tr
                      key={p.name}
                      style={{ borderBottom: "1px solid var(--color-border)" }}
                    >
                      <td
                        style={{
                          padding: "0.35rem 0.5rem 0.35rem 0",
                          fontFamily: "var(--font-mono)",
                        }}
                      >
                        {p.name}
                      </td>
                      <td
                        style={{
                          padding: "0.35rem 0.5rem",
                          color: "var(--color-primary)",
                          fontFamily: "var(--font-mono)",
                        }}
                      >
                        {p.type}
                      </td>
                      <td style={{ padding: "0.35rem 0.5rem" }}>
                        <span
                          style={{
                            fontSize: 11,
                            padding: "0.1rem 0.4rem",
                            borderRadius: 4,
                            background: p.required ? "#dbeafe" : "#f3f4f6",
                            color: p.required ? "#1d4ed8" : "#6b7280",
                            fontWeight: 600,
                            textTransform: "uppercase",
                          }}
                        >
                          {p.required ? "yes" : "no"}
                        </span>
                      </td>
                      <td
                        style={{
                          padding: "0.35rem 0",
                          color: "var(--color-text-muted)",
                        }}
                      >
                        {p.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div
              style={{
                fontSize: 12,
                color: "var(--color-text-muted)",
                borderTop: "1px solid var(--color-border)",
                paddingTop: "0.5rem",
              }}
            >
              <strong>Returns:</strong> {tool.returns}
            </div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: "1.5rem" }}>
        <Link href="/docs" className="button button--ghost">
          ← Back to docs
        </Link>
      </div>
    </div>
  );
}
