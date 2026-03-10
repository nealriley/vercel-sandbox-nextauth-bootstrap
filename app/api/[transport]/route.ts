/**
 * MCP Streamable HTTP endpoint — POST /api/mcp (and GET for SSE discovery).
 *
 * All MCP tool calls go through this route, authenticated with OAuth bearer tokens.
 *
 * ─── Adding new tools ─────────────────────────────────────────────────────────
 *
 *   1. Call server.registerTool() with a name, description, inputSchema, and handler.
 *   2. Use getMcpOwnerFromAuth(extra) to get the authenticated user.
 *   3. Implement your domain logic in lib/ and call it from the handler.
 *
 * See the existing tools below for the pattern.
 */
import { z } from "zod";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyMcpAccessToken } from "@/lib/mcp-auth";
import {
  getAllBlueprints,
  getBlueprintBySlug,
  getDefaultBlueprint,
} from "@/lib/blueprints";
import {
  createSandboxTask,
  MAX_PROMPT_LENGTH,
  VALID_RUNTIMES,
  restoreSessionToken,
  stopSandboxTask,
} from "@/lib/sandbox-service";
import {
  findOwnedSessionBySandboxId,
  listOwnedSessions,
} from "@/lib/session-ownership";
import { buildSessionView } from "@/lib/session-state";
import { buildSandboxUrl } from "@/lib/url";
import { Sandbox } from "@vercel/sandbox";
import type { RuntimeName } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// ─── Auth helper ──────────────────────────────────────────────────────────────

function getMcpOwnerFromAuth(extra: {
  authInfo?: { extra?: Record<string, unknown> };
}): { userId: string; userLogin: string | null } {
  const userId =
    typeof extra.authInfo?.extra?.ownerUserId === "string"
      ? extra.authInfo.extra.ownerUserId
      : null;
  const userLogin =
    typeof extra.authInfo?.extra?.ownerLogin === "string"
      ? extra.authInfo.extra.ownerLogin
      : null;

  if (!userId) {
    throw new Error("MCP request is missing authorized owner context.");
  }

  return { userId, userLogin };
}

// ─── Response helpers ─────────────────────────────────────────────────────────

function jsonResult(payload: Record<string, unknown>, summary?: string) {
  return {
    content: [
      {
        type: "text" as const,
        text: summary ?? JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function toolError(error: unknown) {
  const message = error instanceof Error ? error.message : "Tool call failed.";
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

// ─── MCP handler ─────────────────────────────────────────────────────────────

function createAuthenticatedMcpHandler(request: Request) {
  const mcpHandler = createMcpHandler(
    async (server) => {
      // ── list_blueprints ─────────────────────────────────────────────────────
      server.registerTool(
        "list_blueprints",
        {
          title: "List blueprints",
          description:
            "List all sandbox blueprints available to launch.",
        },
        async () => {
          try {
            const blueprints = getAllBlueprints().map((b) => ({
              slug: b.slug,
              name: b.name,
              description: b.description,
              supportedRuntimes: b.supportedRuntimes,
              defaultRuntime: b.defaultRuntime,
            }));
            return jsonResult({ blueprints });
          } catch (error) {
            return toolError(error);
          }
        }
      );

      // ── list_sandboxes ──────────────────────────────────────────────────────
      server.registerTool(
        "list_sandboxes",
        {
          title: "List sandboxes",
          description: "List the authenticated user's owned sandboxes.",
          inputSchema: {
            includeStopped: z.boolean().optional().describe(
              "Include stopped sandboxes (default: true)"
            ),
          },
        },
        async ({ includeStopped = true }, extra) => {
          try {
            const owner = getMcpOwnerFromAuth(extra);
            const owned = await listOwnedSessions(owner.userId);

            const sandboxes = owned
              .filter((r) => includeStopped || r.status === "active")
              .map((r) => ({
                sandboxId: r.sandboxId,
                sandboxUrl: buildSandboxUrl(request, r.latestViewToken),
                status: r.status,
                blueprintSlug: r.blueprintSlug,
                runtime: r.runtime,
                createdAt: r.createdAt,
                updatedAt: r.updatedAt,
                latestPrompt: r.latestPrompt,
              }));

            return jsonResult({ sandboxes });
          } catch (error) {
            return toolError(error);
          }
        }
      );

      // ── create_sandbox ──────────────────────────────────────────────────────
      server.registerTool(
        "create_sandbox",
        {
          title: "Create sandbox",
          description:
            "Create a new sandbox from a blueprint. Returns a taskId to poll for completion.",
          inputSchema: {
            blueprintSlug: z
              .string()
              .min(1)
              .describe("Blueprint slug (from list_blueprints)"),
            prompt: z.string().max(MAX_PROMPT_LENGTH).optional().describe(
              "Initial prompt or instructions for the task"
            ),
            runtime: z
              .enum(VALID_RUNTIMES as [RuntimeName, ...RuntimeName[]])
              .optional()
              .describe("Runtime to use (default: node24)"),
          },
        },
        async ({ blueprintSlug, prompt = "", runtime }, extra) => {
          try {
            const owner = getMcpOwnerFromAuth(extra);

            const blueprint =
              blueprintSlug === "default"
                ? getDefaultBlueprint()
                : getBlueprintBySlug(blueprintSlug);

            if (!blueprint) {
              return toolError(
                new Error(`Blueprint '${blueprintSlug}' not found.`)
              );
            }

            const selectedRuntime = (runtime ?? blueprint.defaultRuntime) as RuntimeName;
            if (!blueprint.supportedRuntimes.includes(selectedRuntime)) {
              return toolError(
                new Error(
                  `Blueprint '${blueprint.name}' supports: ${blueprint.supportedRuntimes.join(", ")}.`
                )
              );
            }

            const task = await createSandboxTask(request, {
              blueprint,
              prompt,
              runtime: selectedRuntime,
              environment: {},
              ownerUserId: owner.userId,
              ownerLogin: owner.userLogin,
              createdVia: "mcp_oauth",
            });

            return jsonResult(
              { task },
              `Sandbox created (${task.sandboxId}). ` +
                `Poll with get_sandbox(sandboxId="${task.sandboxId}") to check progress. ` +
                `Follow along at: ${task.sandboxUrl}`
            );
          } catch (error) {
            return toolError(error);
          }
        }
      );

      // ── get_sandbox ─────────────────────────────────────────────────────────
      server.registerTool(
        "get_sandbox",
        {
          title: "Get sandbox",
          description:
            "Get the current status, logs, and result of an owned sandbox.",
          inputSchema: {
            sandboxId: z.string().min(1).describe("Sandbox ID from create_sandbox"),
          },
        },
        async ({ sandboxId }, extra) => {
          try {
            const owner = getMcpOwnerFromAuth(extra);

            const record = await findOwnedSessionBySandboxId(
              owner.userId,
              sandboxId
            );
            if (!record) {
              return toolError(new Error(`No owned sandbox found: ${sandboxId}`));
            }

            const session = await restoreSessionToken(record);
            if (!session || record.status === "stopped") {
              return jsonResult(
                { status: "stopped", sandboxId, blueprintSlug: record.blueprintSlug },
                `Sandbox ${sandboxId} is stopped.`
              );
            }

            const sandbox = await Sandbox.get({ sandboxId: session.sandboxId });
            const view = await buildSessionView(request, sandbox, session);
            view.blueprintSlug = record.blueprintSlug;

            const isComplete =
              view.status === "complete" ||
              view.status === "failed" ||
              view.status === "stopped";

            return jsonResult(
              { view },
              `Sandbox ${sandboxId}: ${view.phase}` +
                (view.result ? `\nResult: ${view.result.slice(0, 500)}` : "") +
                (!isComplete
                  ? "\n\nThe task is still running — call get_sandbox again to poll."
                  : "")
            );
          } catch (error) {
            return toolError(error);
          }
        }
      );

      // ── stop_sandbox ─────────────────────────────────────────────────────────
      server.registerTool(
        "stop_sandbox",
        {
          title: "Stop sandbox",
          description: "Stop an owned sandbox immediately.",
          inputSchema: {
            sandboxId: z.string().min(1).describe("Sandbox ID to stop"),
          },
        },
        async ({ sandboxId }, extra) => {
          try {
            const owner = getMcpOwnerFromAuth(extra);

            const record = await findOwnedSessionBySandboxId(
              owner.userId,
              sandboxId
            );
            if (!record) {
              return toolError(new Error(`No owned sandbox found: ${sandboxId}`));
            }

            const session = await restoreSessionToken(record);
            const token = session ?? {
              sessionKey: record.sessionKey,
              sandboxId: record.sandboxId,
              runtime: record.runtime,
              ports: record.ports,
              createdAt: record.createdAt,
              viewToken: record.latestViewToken,
              ownerUserId: record.ownerUserId,
              ownerLogin: record.ownerLogin,
            };

            await stopSandboxTask(token, record.latestPrompt);

            return jsonResult(
              { sandboxId, status: "stopped" },
              `Sandbox ${sandboxId} stopped.`
            );
          } catch (error) {
            return toolError(error);
          }
        }
      );

      // ── read_sandbox_file ────────────────────────────────────────────────────
      server.registerTool(
        "read_sandbox_file",
        {
          title: "Read sandbox file",
          description: "Read a UTF-8 text file from an owned sandbox.",
          inputSchema: {
            sandboxId: z.string().min(1),
            path: z
              .string()
              .min(1)
              .describe("Absolute path to the file (e.g. /sandbox/output.txt)"),
          },
        },
        async ({ sandboxId, path }, extra) => {
          try {
            const owner = getMcpOwnerFromAuth(extra);

            const record = await findOwnedSessionBySandboxId(
              owner.userId,
              sandboxId
            );
            if (!record) {
              return toolError(new Error(`No owned sandbox found: ${sandboxId}`));
            }

            const session = await restoreSessionToken(record);
            if (!session || record.status === "stopped") {
              return toolError(new Error("Sandbox is stopped."));
            }

            const MAX_BYTES = 500_000;
            const sandbox = await Sandbox.get({ sandboxId: session.sandboxId });
            const buf = await sandbox.readFileToBuffer({ path });
            if (!buf) return toolError(new Error("File not found."));

            const nodeBuf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
            if (nodeBuf.byteLength > MAX_BYTES) {
              return toolError(
                new Error(`File is too large (max ${MAX_BYTES} bytes).`)
              );
            }

            const content = new TextDecoder("utf-8", { fatal: true }).decode(
              nodeBuf
            );
            return jsonResult({
              path,
              sizeBytes: nodeBuf.byteLength,
              content,
            });
          } catch (error) {
            return toolError(error);
          }
        }
      );
    },
    {
      serverInfo: {
        // Update this with your service name and version
        name: "sandbox-service",
        version: "1.0.0",
      },
    },
    {
      basePath: "/api",
      disableSse: true,
      maxDuration: 60,
      onEvent(event) {
        if (
          event.type === "REQUEST_RECEIVED" ||
          event.type === "REQUEST_COMPLETED" ||
          event.type === "ERROR"
        ) {
          console.log(
            JSON.stringify({ namespace: "mcp", requestUrl: request.url, ...event })
          );
        }
      },
    }
  );

  return withMcpAuth(mcpHandler, verifyMcpAccessToken, {
    required: true,
    requiredScopes: ["mcp"],
    resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp",
  });
}

async function handleMcpRequest(
  req: Request,
  params: Promise<{ transport: string }>
) {
  const { transport } = await params;
  if (transport !== "mcp") {
    return new Response("Not found", { status: 404 });
  }
  const handler = createAuthenticatedMcpHandler(req);
  return handler(req);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ transport: string }> }
) {
  return handleMcpRequest(req, params);
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ transport: string }> }
) {
  return handleMcpRequest(req, params);
}
