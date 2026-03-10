/**
 * POST /api/sandboxes/[sessionToken]/stop — Stop a sandbox.
 *
 * [sessionToken] is a signed session token (ses_…).
 * Callers must be the session owner (verified by both the token payload
 * and the active website session).
 */
import type { NextRequest } from "next/server";
import { getWebsiteUser } from "@/auth";
import { invalidTokenResponse } from "@/lib/auth";
import { getOwnedSession } from "@/lib/session-ownership";
import { stopSandboxTask } from "@/lib/sandbox-service";
import { decodeSessionToken } from "@/lib/tokens";
import { getErrorMessage } from "@/lib/route-errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionToken: string }> }
) {
  const { sessionToken } = await params;

  let session;
  try {
    session = decodeSessionToken(sessionToken);
  } catch (error) {
    return invalidTokenResponse(error, "Invalid session token.");
  }

  try {
    const user = await getWebsiteUser();
    if (!user || user.id !== session.ownerUserId) {
      return Response.json({ error: "Unauthorized." }, { status: 401 });
    }

    const record = await getOwnedSession(session.sessionKey);

    await stopSandboxTask(session, record?.latestPrompt ?? null);

    return Response.json(
      { sandboxId: session.sandboxId, status: "stopped" },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Failed to stop sandbox:", error);
    return Response.json(
      { error: getErrorMessage(error, "Failed to stop sandbox.") },
      { status: 500 }
    );
  }
}
