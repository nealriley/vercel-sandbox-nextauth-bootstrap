/**
 * POST /api/sandboxes — Create a new sandbox
 * GET  /api/sandboxes — List the user's owned sandboxes
 *
 * Auth (either method accepted):
 *   • GitHub OAuth session cookie (website users)
 *   • X-Api-Key header matching API_KEY env var (machine clients)
 */
import type { NextRequest } from "next/server";
import { getWebsiteUser } from "@/auth";
import { validateApiKey, tokenConfigurationErrorResponse } from "@/lib/auth";
import {
  getAllBlueprints,
  getBlueprintBySlug,
  getDefaultBlueprint,
} from "@/lib/blueprints";
import {
  createSandboxTask,
  MAX_PROMPT_LENGTH,
  VALID_RUNTIMES,
} from "@/lib/sandbox-service";
import { listOwnedSessions } from "@/lib/session-ownership";
import { assertTokenConfiguration } from "@/lib/tokens";
import { buildSandboxUrl } from "@/lib/url";
import { getErrorMessage } from "@/lib/route-errors";
import type { RuntimeName } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// ─── Shared auth helper ───────────────────────────────────────────────────────

/**
 * Resolve the caller identity from either API key or GitHub session.
 * Returns the identity on success, or an error Response on failure.
 */
async function resolveCallerIdentity(req: NextRequest): Promise<
  | { userId: string; login: string | null }
  | Response
> {
  // Machine clients: X-Api-Key header
  if (req.headers.has("X-Api-Key")) {
    const keyError = validateApiKey(req);
    if (keyError) return keyError;
    // API key callers use a sentinel user identity
    return { userId: "api_key", login: null };
  }

  // Website users: GitHub OAuth session
  const user = await getWebsiteUser();
  if (user) return { userId: user.id, login: user.login };

  return Response.json(
    { error: "Authenticate with GitHub or supply an X-Api-Key header." },
    { status: 401 }
  );
}

// ─── POST /api/sandboxes ──────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    const caller = await resolveCallerIdentity(req);
    if (caller instanceof Response) return caller;

    let body: {
      blueprintSlug?: string;
      prompt?: string;
      runtime?: string;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const {
      blueprintSlug = getDefaultBlueprint().slug,
      prompt = "",
      runtime = "node24",
    } = body;

    if (typeof prompt !== "string" || prompt.length > MAX_PROMPT_LENGTH) {
      return Response.json(
        {
          error: `Prompt must be a string of at most ${MAX_PROMPT_LENGTH} characters.`,
        },
        { status: 400 }
      );
    }

    if (!VALID_RUNTIMES.includes(runtime as RuntimeName)) {
      return Response.json(
        { error: `runtime must be one of: ${VALID_RUNTIMES.join(", ")}` },
        { status: 400 }
      );
    }

    const blueprint = getBlueprintBySlug(blueprintSlug);
    if (!blueprint) {
      return Response.json(
        { error: `Blueprint '${blueprintSlug}' not found.` },
        { status: 400 }
      );
    }

    if (!blueprint.supportedRuntimes.includes(runtime as RuntimeName)) {
      return Response.json(
        {
          error: `Blueprint '${blueprint.name}' supports: ${blueprint.supportedRuntimes.join(", ")}.`,
        },
        { status: 400 }
      );
    }

    try {
      assertTokenConfiguration();
    } catch (error) {
      return tokenConfigurationErrorResponse(error);
    }

    const response = await createSandboxTask(req, {
      blueprint,
      prompt,
      runtime: runtime as RuntimeName,
      environment: {},
      ownerUserId: caller.userId,
      ownerLogin: caller.login,
      createdVia: caller.userId === "api_key" ? "api_key" : "github",
    });

    return Response.json(response, {
      status: 202,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to create sandbox:", error);
    return Response.json(
      { error: getErrorMessage(error, "Failed to create sandbox.") },
      { status: 500 }
    );
  }
}

// ─── GET /api/sandboxes ───────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    const caller = await resolveCallerIdentity(req);
    if (caller instanceof Response) return caller;

    const owned = await listOwnedSessions(caller.userId);
    const sandboxes = owned.map((record) => ({
      sandboxId: record.sandboxId,
      sandboxUrl: buildSandboxUrl(req, record.latestViewToken),
      status: record.status,
      blueprintSlug: record.blueprintSlug,
      runtime: record.runtime,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      latestPrompt: record.latestPrompt,
    }));

    const blueprints = getAllBlueprints().map((b) => ({
      slug: b.slug,
      name: b.name,
      description: b.description,
      supportedRuntimes: b.supportedRuntimes,
    }));

    return Response.json(
      { sandboxes, blueprints },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Failed to list sandboxes:", error);
    return Response.json(
      { error: getErrorMessage(error, "Failed to list sandboxes.") },
      { status: 500 }
    );
  }
}
