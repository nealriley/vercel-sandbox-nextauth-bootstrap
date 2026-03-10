/**
 * GET /api/tasks/[taskToken] — Poll task status.
 *
 * [taskToken] is a signed task token (tsk_…) returned by POST /api/sandboxes.
 * Returns a TaskResponse reflecting the current state of the running task.
 * The taskToken is refreshed (TTL extended) on each successful response.
 */
import type { NextRequest } from "next/server";
import { Sandbox } from "@vercel/sandbox";
import { invalidTokenResponse } from "@/lib/auth";
import { getOwnedSession } from "@/lib/session-ownership";
import {
  buildStoppedTaskResponse,
  buildTaskResponse,
} from "@/lib/session-state";
import {
  decodeSessionToken,
  decodeTaskToken,
  encodeTaskToken,
} from "@/lib/tokens";
import { getErrorMessage, isMissingSandboxError } from "@/lib/route-errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ taskToken: string }> }
) {
  const { taskToken } = await params;

  let taskData;
  try {
    taskData = decodeTaskToken(taskToken);
  } catch (error) {
    return invalidTokenResponse(error, "Invalid task token.");
  }

  try {
    const sessionData = taskData.session;
    const record = await getOwnedSession(sessionData.sessionKey);
    const sandbox = await Sandbox.get({ sandboxId: sessionData.sandboxId });
    const response = await buildTaskResponse(req, sandbox, sessionData, taskToken);

    // Refresh the task token TTL so callers can keep polling without re-auth
    response.taskId = encodeTaskToken({
      ...taskData,
      session: decodeSessionToken(response.sessionId),
    });
    response.blueprintSlug = record?.blueprintSlug ?? null;

    return Response.json(response, {
      status: response.errorCode === "task_not_found" ? 404 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (isMissingSandboxError(error)) {
      const response = buildStoppedTaskResponse(req, taskData.session, taskToken);
      const record = await getOwnedSession(taskData.session.sessionKey).catch(
        () => null
      );
      response.blueprintSlug = record?.blueprintSlug ?? null;
      return Response.json(response, { headers: { "Cache-Control": "no-store" } });
    }

    console.error("Failed to check task:", error);
    return Response.json(
      { error: getErrorMessage(error, "Failed to check task status.") },
      { status: 500 }
    );
  }
}
