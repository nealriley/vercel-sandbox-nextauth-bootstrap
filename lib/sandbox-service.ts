/**
 * Sandbox service — create and stop sandboxes.
 *
 * This is the central entry point for sandbox lifecycle management.
 * It creates the Vercel Sandbox, bootstraps it via the Blueprint, starts
 * the detached runner task, and registers ownership in Redis.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { Sandbox } from "@vercel/sandbox";
import type { Blueprint } from "./blueprints.js";
import {
  initializeSessionState,
  makeTaskRecord,
} from "./session-state.js";
import { touchOwnedSession } from "./session-ownership.js";
import {
  encodeSessionToken,
  encodeTaskToken,
  encodeViewToken,
} from "./tokens.js";
import { startSandboxTask } from "./sandbox-runner.js";
import { buildSandboxUrl } from "./url.js";
import type {
  AuthProvider,
  RuntimeName,
  SessionToken,
  TaskResponse,
} from "./types.js";

export const VALID_RUNTIMES: RuntimeName[] = ["node24", "node22", "python3.13"];
export const MAX_PROMPT_LENGTH = 100_000;

/**
 * Create a sandbox from a Blueprint, run the initial task, and return a
 * TaskResponse. Stops and cleans up the sandbox if anything fails.
 */
export async function createSandboxTask(
  req: Request | NextRequest,
  args: {
    blueprint: Blueprint;
    prompt: string;
    runtime: RuntimeName;
    environment: Record<string, string>;
    ownerUserId: string;
    ownerLogin: string | null;
    createdVia?: AuthProvider;
  }
): Promise<TaskResponse> {
  const {
    blueprint,
    prompt,
    runtime,
    environment,
    ownerUserId,
    ownerLogin,
    createdVia = "github",
  } = args;

  // Create the sandbox
  const sandbox = await Sandbox.create({
    runtime,
    resources: { vcpus: blueprint.vcpus },
    timeout: blueprint.timeoutMs,
    ports: blueprint.ports,
    // Pass environment variables into the sandbox
    env: environment,
  } as Parameters<typeof Sandbox.create>[0]);

  try {
    const createdAt = Date.now();
    const sessionKey = randomUUID();
    const viewToken = encodeViewToken({
      sessionKey,
      sandboxId: sandbox.sandboxId,
      ownerUserId,
      createdAt,
    });

    // Bootstrap the sandbox (install deps, write config, etc.)
    await blueprint.bootstrap(sandbox, { runtime, environment });

    const sessionData: SessionToken = {
      sessionKey,
      sandboxId: sandbox.sandboxId,
      runtime,
      ports: blueprint.ports,
      createdAt,
      viewToken,
      ownerUserId,
      ownerLogin,
    };

    const sessionId = encodeSessionToken(sessionData);
    const taskFileId = randomUUID();

    // Build and launch the runner script
    const script = blueprint.buildRunnerScript({ prompt, taskFileId, environment });
    const cmdId = await startSandboxTask(sandbox, script, taskFileId);

    const taskId = encodeTaskToken({
      session: sessionData,
      cmdId,
      taskFileId,
      createdAt: Date.now(),
    });

    const taskRecord = makeTaskRecord({
      taskId,
      taskFileId,
      cmdId,
      prompt: prompt || `Run ${blueprint.name}`,
    });

    // Persist session state inside the sandbox and register ownership in Redis
    await initializeSessionState(sandbox, sessionData, taskRecord);
    await touchOwnedSession({
      session: sessionData,
      updatedAt: taskRecord.updatedAt,
      latestPrompt: taskRecord.prompt,
      status: "active",
      blueprintSlug: blueprint.slug,
      createdVia,
    });

    const sandboxUrl = buildSandboxUrl(req, viewToken);

    return {
      taskId,
      sandboxId: sandbox.sandboxId,
      sessionId,
      blueprintSlug: blueprint.slug,
      status: "accepted",
      phase: "queued",
      phaseDetail: null,
      isComplete: false,
      createdAt: taskRecord.createdAt,
      updatedAt: taskRecord.updatedAt,
      completedAt: null,
      result: null,
      previewUrl: null,
      previewStatus: "not-ready",
      consoleTail: null,
      sandboxUrl,
      errorCode: null,
      recoveryAction: "none",
      error: null,
    };
  } catch (error) {
    // Clean up the sandbox on any failure to avoid orphaned resources
    await sandbox.stop().catch(() => {});
    throw error;
  }
}

/**
 * Stop a sandbox and mark it as stopped in Redis.
 */
export async function stopSandboxTask(
  session: SessionToken,
  latestPrompt: string | null
): Promise<void> {
  try {
    const sandbox = await Sandbox.get({ sandboxId: session.sandboxId });
    await sandbox.stop();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isGone = message.includes("not found") || message.includes("already");
    if (!isGone) throw error;
  }

  await touchOwnedSession({
    session,
    updatedAt: Date.now(),
    latestPrompt,
    status: "stopped",
  });
}

/**
 * Try to reconnect to a live sandbox using an ownership record.
 * Returns a SessionToken if the sandbox is reachable, null otherwise.
 */
export async function restoreSessionToken(
  record: import("./types.js").SessionOwnershipRecord
): Promise<SessionToken | null> {
  try {
    await Sandbox.get({ sandboxId: record.sandboxId });
    return {
      sessionKey: record.sessionKey,
      sandboxId: record.sandboxId,
      runtime: record.runtime,
      ports: record.ports,
      createdAt: record.createdAt,
      viewToken: record.latestViewToken,
      ownerUserId: record.ownerUserId,
      ownerLogin: record.ownerLogin,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("not found") || message.includes("ENOENT")) {
      return null;
    }
    throw error;
  }
}
