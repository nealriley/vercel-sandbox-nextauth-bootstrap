/**
 * OpenAPI 3.1 specification for the Sandbox Service REST API.
 *
 * Usage:
 *   import { buildOpenApiSpec } from "@/lib/openapi";
 *   const spec = buildOpenApiSpec("https://example.com");
 *
 * Served at GET /api/openapi.json.
 * Rendered at GET /docs/api (Scalar UI).
 */

export interface OpenApiSpec {
  openapi: string;
  info: Record<string, unknown>;
  servers: Array<{ url: string; description?: string }>;
  components: Record<string, unknown>;
  paths: Record<string, unknown>;
  tags: Array<{ name: string; description: string }>;
}

export function buildOpenApiSpec(baseUrl: string): OpenApiSpec {
  return {
    openapi: "3.1.0",

    info: {
      title: "Sandbox Service API",
      version: "1.0.0",
      description: [
        "REST API for creating, managing, and monitoring Vercel Sandboxes.",
        "",
        "## Authentication",
        "",
        "Two authentication methods are accepted on most endpoints:",
        "",
        "- **GitHub OAuth session** — sign in via the web UI; the session cookie is",
        "  sent automatically by the browser.",
        "",
        "- **API Key** — pass `X-Api-Key: <API_KEY>` as a request header.",
        "  Set the `API_KEY` environment variable on your deployment.",
        "",
        "The MCP endpoint (`/api/mcp`) uses a separate **OAuth 2.0 with PKCE** flow.",
        "See the MCP docs at `/docs/mcp` for details.",
      ].join("\n"),
      contact: {
        name: "API Reference",
        url: `${baseUrl}/docs/api`,
      },
    },

    servers: [
      {
        url: baseUrl,
        description: "Current deployment",
      },
    ],

    tags: [
      {
        name: "Sandboxes",
        description: "Create, list, view, and stop sandboxes.",
      },
      {
        name: "Tasks",
        description: "Poll the status of a running or completed sandbox task.",
      },
      {
        name: "System",
        description: "Health check and service metadata.",
      },
    ],

    components: {
      securitySchemes: {
        GitHubSession: {
          type: "apiKey",
          in: "cookie",
          name: "next-auth.session-token",
          description: "GitHub OAuth session cookie set by the web UI sign-in flow.",
        },
        ApiKey: {
          type: "apiKey",
          in: "header",
          name: "X-Api-Key",
          description: "Static API key. Set `API_KEY` in your deployment environment.",
        },
      },

      schemas: {
        // ─── Enums ─────────────────────────────────────────────────────────────

        RuntimeName: {
          type: "string",
          enum: ["node24", "node22", "python3.13"],
          description: "Vercel Sandbox runtime identifier.",
          example: "node24",
        },

        TaskStatus: {
          type: "string",
          enum: ["accepted", "running", "complete", "failed", "stopped"],
          description: "Lifecycle status of a task or sandbox.",
        },

        TaskPhase: {
          type: "string",
          enum: ["queued", "booting", "running", "complete", "failed", "stopped"],
          description: "Fine-grained execution phase reported by the runner script.",
        },

        PreviewStatus: {
          type: "string",
          enum: ["not-ready", "starting", "ready"],
          description: "Availability of the sandbox HTTP preview port.",
        },

        OwnedSandboxStatus: {
          type: "string",
          enum: ["active", "stopped"],
          description: "Persisted lifecycle state of an owned sandbox.",
        },

        // ─── Response shapes ───────────────────────────────────────────────────

        Blueprint: {
          type: "object",
          required: ["slug", "name", "description", "supportedRuntimes"],
          properties: {
            slug: {
              type: "string",
              description: "Unique identifier used when creating a sandbox.",
              example: "hello-world",
            },
            name: { type: "string", example: "Hello World" },
            description: { type: "string" },
            supportedRuntimes: {
              type: "array",
              items: { $ref: "#/components/schemas/RuntimeName" },
            },
            defaultRuntime: { $ref: "#/components/schemas/RuntimeName" },
          },
        },

        TaskResponse: {
          type: "object",
          description:
            "Returned immediately after creating a sandbox (status 202) and " +
            "on each poll of GET /api/tasks/{taskToken}.",
          required: [
            "taskId", "sandboxId", "sessionId", "status", "phase",
            "isComplete", "recoveryAction",
          ],
          properties: {
            taskId: {
              type: "string",
              description:
                "Signed task token (tsk_…). Pass to GET /api/tasks/{taskToken} to poll. " +
                "The TTL is refreshed on each successful poll response.",
            },
            sandboxId: {
              type: "string",
              description: "Vercel Sandbox identifier (sb_…).",
              example: "sb_abc123",
            },
            sessionId: {
              type: "string",
              description: "Signed session token (ses_…) for the sandbox.",
            },
            blueprintSlug: {
              type: ["string", "null"],
              description: "Blueprint used to create the sandbox.",
            },
            status: { $ref: "#/components/schemas/TaskStatus" },
            phase: { $ref: "#/components/schemas/TaskPhase" },
            phaseDetail: { type: ["string", "null"] },
            isComplete: {
              type: "boolean",
              description: "True when status is complete, failed, or stopped.",
            },
            createdAt: { type: ["number", "null"], description: "Unix ms timestamp." },
            updatedAt: { type: ["number", "null"] },
            completedAt: { type: ["number", "null"] },
            result: {
              type: ["string", "null"],
              description: "Final output written by the runner script.",
            },
            previewUrl: {
              type: ["string", "null"],
              description: "Public URL for the sandbox's exposed HTTP port, if any.",
            },
            previewStatus: { $ref: "#/components/schemas/PreviewStatus" },
            consoleTail: {
              type: ["string", "null"],
              description: "Last 20 log lines, newline-separated.",
            },
            sandboxUrl: {
              type: ["string", "null"],
              description: "Web UI link to view this sandbox.",
            },
            errorCode: {
              type: ["string", "null"],
              enum: [null, "sandbox_busy", "sandbox_stopped", "task_not_found", "task_failed"],
            },
            recoveryAction: {
              type: "string",
              enum: ["none", "wait", "retry", "start_new"],
            },
            error: { type: ["string", "null"] },
          },
        },

        SandboxListItem: {
          type: "object",
          required: [
            "sandboxId", "sandboxUrl", "status", "runtime", "createdAt", "updatedAt",
          ],
          properties: {
            sandboxId: { type: "string" },
            sandboxUrl: { type: "string", format: "uri" },
            status: { $ref: "#/components/schemas/OwnedSandboxStatus" },
            blueprintSlug: { type: ["string", "null"] },
            runtime: { $ref: "#/components/schemas/RuntimeName" },
            createdAt: { type: "number" },
            updatedAt: { type: "number" },
            latestPrompt: { type: ["string", "null"] },
          },
        },

        SessionViewTask: {
          type: "object",
          required: ["taskId", "prompt", "status", "phase", "createdAt", "updatedAt"],
          properties: {
            taskId: { type: "string" },
            prompt: { type: "string" },
            status: { $ref: "#/components/schemas/TaskStatus" },
            phase: { $ref: "#/components/schemas/TaskPhase" },
            phaseDetail: { type: ["string", "null"] },
            createdAt: { type: "number" },
            updatedAt: { type: "number" },
            completedAt: { type: ["number", "null"] },
            result: { type: ["string", "null"] },
            error: { type: ["string", "null"] },
          },
        },

        SessionViewResponse: {
          type: "object",
          description: "Full session view returned by GET /api/sandboxes/{sessionToken}.",
          required: [
            "sessionKey", "sandboxId", "sandboxUrl",
            "status", "phase", "consoleText", "logEntries", "tasks",
          ],
          properties: {
            sessionKey: { type: "string", description: "Stable UUID for this session." },
            sandboxId: { type: "string" },
            sandboxUrl: { type: "string", format: "uri" },
            blueprintSlug: { type: ["string", "null"] },
            status: { $ref: "#/components/schemas/TaskStatus" },
            phase: { $ref: "#/components/schemas/TaskPhase" },
            phaseDetail: { type: ["string", "null"] },
            currentTaskId: { type: ["string", "null"] },
            latestPrompt: { type: ["string", "null"] },
            createdAt: { type: ["number", "null"] },
            updatedAt: { type: ["number", "null"] },
            previewUrl: { type: ["string", "null"], format: "uri" },
            previewStatus: { $ref: "#/components/schemas/PreviewStatus" },
            result: { type: ["string", "null"] },
            error: { type: ["string", "null"] },
            consoleText: { type: "string" },
            consoleTail: { type: ["string", "null"] },
            logEntries: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  ts: { type: "number" },
                  type: { type: "string" },
                  phase: { type: ["string", "null"] },
                  text: { type: "string" },
                },
              },
            },
            tasks: {
              type: "array",
              items: { $ref: "#/components/schemas/SessionViewTask" },
            },
          },
        },

        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string", description: "Human-readable error message." },
          },
        },
      },
    },

    paths: {
      // ─── POST /api/sandboxes ─────────────────────────────────────────────────
      "/api/sandboxes": {
        post: {
          operationId: "createSandbox",
          summary: "Create a sandbox",
          description:
            "Create a new Vercel Sandbox from a blueprint and launch the initial runner task. " +
            "Returns immediately with status 202 and a `taskId` to poll for completion.",
          tags: ["Sandboxes"],
          security: [{ GitHubSession: [] }, { ApiKey: [] }],
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    blueprintSlug: {
                      type: "string",
                      description:
                        "Blueprint slug (from `GET /api/sandboxes` blueprints list). " +
                        "Defaults to the service's default blueprint.",
                      example: "hello-world",
                    },
                    prompt: {
                      type: "string",
                      maxLength: 100000,
                      description: "Initial instructions passed to the runner script.",
                      example: "Print hello world and write the result to /sandbox/output.txt",
                    },
                    runtime: {
                      $ref: "#/components/schemas/RuntimeName",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "202": {
              description: "Sandbox created. Poll `taskId` for completion.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/TaskResponse" },
                },
              },
            },
            "400": {
              description: "Invalid request body.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
            "401": {
              description: "Not authenticated.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
            "500": {
              description: "Server error.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },

        // ─── GET /api/sandboxes ────────────────────────────────────────────────
        get: {
          operationId: "listSandboxes",
          summary: "List sandboxes",
          description:
            "List all sandboxes owned by the authenticated caller, along with " +
            "the available blueprints.",
          tags: ["Sandboxes"],
          security: [{ GitHubSession: [] }, { ApiKey: [] }],
          responses: {
            "200": {
              description: "List of owned sandboxes and available blueprints.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["sandboxes", "blueprints"],
                    properties: {
                      sandboxes: {
                        type: "array",
                        items: { $ref: "#/components/schemas/SandboxListItem" },
                      },
                      blueprints: {
                        type: "array",
                        items: { $ref: "#/components/schemas/Blueprint" },
                      },
                    },
                  },
                },
              },
            },
            "401": {
              description: "Not authenticated.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
      },

      // ─── GET /api/sandboxes/{sessionToken} ────────────────────────────────────
      "/api/sandboxes/{sessionToken}": {
        get: {
          operationId: "getSandbox",
          summary: "Get sandbox view",
          description:
            "Fetch the full session view for an owned sandbox, including live task status, " +
            "console output, and log entries. Requires the caller to be the sandbox owner.",
          tags: ["Sandboxes"],
          security: [{ GitHubSession: [] }],
          parameters: [
            {
              name: "sessionToken",
              in: "path",
              required: true,
              schema: { type: "string" },
              description:
                "Signed session token (`ses_…`) from the `sessionId` field of a TaskResponse.",
            },
          ],
          responses: {
            "200": {
              description: "Full session view.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/SessionViewResponse" },
                },
              },
            },
            "400": {
              description: "Invalid or expired session token.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
            "401": {
              description: "Not authenticated or not the sandbox owner.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
            "404": {
              description: "Sandbox not found or has been stopped.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
      },

      // ─── POST /api/sandboxes/{sessionToken}/stop ──────────────────────────────
      "/api/sandboxes/{sessionToken}/stop": {
        post: {
          operationId: "stopSandbox",
          summary: "Stop a sandbox",
          description:
            "Immediately stop an owned sandbox. The sandbox cannot be restarted; " +
            "create a new one if needed.",
          tags: ["Sandboxes"],
          security: [{ GitHubSession: [] }],
          parameters: [
            {
              name: "sessionToken",
              in: "path",
              required: true,
              schema: { type: "string" },
              description: "Signed session token (`ses_…`) for the sandbox to stop.",
            },
          ],
          responses: {
            "200": {
              description: "Sandbox stopped.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      sandboxId: { type: "string" },
                      status: { type: "string", enum: ["stopped"] },
                    },
                  },
                },
              },
            },
            "401": {
              description: "Not authenticated or not the sandbox owner.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
      },

      // ─── GET /api/tasks/{taskToken} ───────────────────────────────────────────
      "/api/tasks/{taskToken}": {
        get: {
          operationId: "getTask",
          summary: "Poll task status",
          description:
            "Poll the status of a running or completed sandbox task. " +
            "The `taskToken` is refreshed (TTL extended) on each successful response — " +
            "always use the `taskId` from the latest response for the next poll.",
          tags: ["Tasks"],
          parameters: [
            {
              name: "taskToken",
              in: "path",
              required: true,
              schema: { type: "string" },
              description:
                "Signed task token (`tsk_…`) from the `taskId` field of a TaskResponse.",
            },
          ],
          responses: {
            "200": {
              description:
                "Current task state. Check `isComplete` to know when to stop polling.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/TaskResponse" },
                },
              },
            },
            "400": {
              description: "Invalid or expired task token.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
      },

      // ─── GET /api/health ──────────────────────────────────────────────────────
      "/api/health": {
        get: {
          operationId: "health",
          summary: "Health check",
          description: "Returns service status. No authentication required. Returns 500 if a dependency check fails.",
          tags: ["System"],
          responses: {
            "200": {
              description: "Service is healthy.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", enum: ["ok"] },
                      timestamp: { type: "string", format: "date-time" },
                    },
                  },
                },
              },
            },
            "500": {
              description: "One or more dependency checks failed.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Error" },
                },
              },
            },
          },
        },
      },
    },
  };
}
