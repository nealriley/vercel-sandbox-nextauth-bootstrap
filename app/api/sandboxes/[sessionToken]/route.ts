/**
 * GET /api/sandboxes/[sessionToken] — Get the full session view for a sandbox.
 *
 * [sessionToken] is a signed session token (ses_…) returned by POST /api/sandboxes.
 */
import type { NextRequest } from "next/server";
import { Sandbox } from "@vercel/sandbox";
import { getWebsiteUser } from "@/auth";
import { invalidTokenResponse } from "@/lib/auth";
import { getOwnedSession } from "@/lib/session-ownership";
import { buildSessionView } from "@/lib/session-state";
import { decodeSessionToken } from "@/lib/tokens";
import { getErrorMessage, isMissingSandboxError } from "@/lib/route-errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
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
    if (!record) {
      return Response.json({ error: "Session not found." }, { status: 404 });
    }

    const sandbox = await Sandbox.get({ sandboxId: session.sandboxId });
    const view = await buildSessionView(req, sandbox, session);
    view.blueprintSlug = record.blueprintSlug;

    return Response.json(view, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isMissingSandboxError(error)) {
      return Response.json(
        { error: "Sandbox not found or has been stopped." },
        { status: 404 }
      );
    }
    console.error("Failed to get sandbox view:", error);
    return Response.json(
      { error: getErrorMessage(error, "Failed to get sandbox view.") },
      { status: 500 }
    );
  }
}
