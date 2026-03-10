/**
 * Session state machine.
 *
 * Responsible for reading sandbox filesystem state and building the
 * TaskResponse / SessionViewResponse shapes returned by the API.
 *
 * File layout inside the sandbox:
 *   /sandbox/.session.json               ← session metadata (tasks list)
 *   /sandbox/.task-{id}.log.jsonl        ← JSONL log entries (one JSON object per line)
 *   /sandbox/.task-{id}.result.json      ← final result (single JSON object)
 *
 * JSONL log entry schema (written by sandbox-runner.ts → writeLog):
 *   { ts: number, type: string, text: string, phase: TaskPhase | null }
 *
 * Result file schema (written by sandbox-runner.ts → writeResult):
 *   { result: string, status: "complete" | "failed", completedAt: number }
 */
import type { Sandbox } from "@vercel/sandbox";
import {
  readTaskCommandState,
  readTaskLogs,
  readTaskResult,
  sessionStatePath,
} from "./sandbox-runner.js";
import {
  decodeSessionToken,
  decodeTaskToken,
  encodeSessionToken,
} from "./tokens.js";
import { buildSandboxUrl } from "./url.js";
import type {
  PreviewStatus,
  SessionLogEntry,
  SessionState,
  SessionTaskRecord,
  SessionToken,
  SessionViewResponse,
  SessionViewTask,
  TaskPhase,
  TaskResponse,
  TaskStatus,
} from "./types.js";

const CONSOLE_TAIL_LINES = 20;
const MAX_LOG_ENTRIES = 200;

// ─── Session state file ───────────────────────────────────────────────────────

export async function readSessionState(
  sandbox: Pick<Sandbox, "readFileToBuffer">
): Promise<SessionState | null> {
  try {
    const buf = await sandbox.readFileToBuffer({ path: sessionStatePath() });
    if (!buf) return null;
    const raw = Buffer.isBuffer(buf)
      ? buf.toString("utf-8")
      : Buffer.from(buf).toString("utf-8");
    return JSON.parse(raw) as SessionState;
  } catch {
    return null;
  }
}

export async function writeSessionState(
  sandbox: Pick<Sandbox, "writeFiles">,
  state: SessionState
): Promise<void> {
  await sandbox.writeFiles([
    {
      path: sessionStatePath(),
      content: Buffer.from(JSON.stringify(state)),
    },
  ]);
}

export function createEmptySessionState(session: SessionToken): SessionState {
  return {
    sessionKey: session.sessionKey,
    ownerUserId: session.ownerUserId,
    ownerLogin: session.ownerLogin,
    runtime: session.runtime,
    ports: session.ports,
    createdAt: session.createdAt,
    updatedAt: session.createdAt,
    stoppedAt: null,
    tasks: [],
  };
}

export function makeTaskRecord(args: {
  taskId: string;
  taskFileId: string;
  cmdId: string;
  prompt: string;
}): SessionTaskRecord {
  const now = Date.now();
  return {
    taskId: args.taskId,
    taskFileId: args.taskFileId,
    cmdId: args.cmdId,
    prompt: args.prompt,
    status: "accepted",
    phase: "queued",
    phaseDetail: null,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    lastLogAt: null,
    result: null,
    error: null,
  };
}

export async function initializeSessionState(
  sandbox: Pick<Sandbox, "writeFiles">,
  session: SessionToken,
  firstTask: SessionTaskRecord
): Promise<void> {
  const state = createEmptySessionState(session);
  state.tasks = [firstTask];
  await writeSessionState(sandbox, state);
}

export function findCurrentTask(
  state: SessionState
): SessionTaskRecord | null {
  return (
    state.tasks.find(
      (t) => t.status === "accepted" || t.status === "running"
    ) ?? null
  );
}

// ─── Phase / status helpers ───────────────────────────────────────────────────

function coercePhase(value: unknown): TaskPhase {
  const phases: TaskPhase[] = [
    "queued", "booting", "running", "complete", "failed", "stopped",
  ];
  return phases.includes(value as TaskPhase)
    ? (value as TaskPhase)
    : "running";
}

function coerceStatus(value: unknown): TaskStatus {
  const statuses: TaskStatus[] = [
    "accepted", "running", "complete", "failed", "stopped",
  ];
  return statuses.includes(value as TaskStatus)
    ? (value as TaskStatus)
    : "running";
}

function phaseToStatus(phase: TaskPhase): TaskStatus {
  if (phase === "complete") return "complete";
  if (phase === "failed") return "failed";
  if (phase === "stopped") return "stopped";
  return "running";
}

// ─── Log parsing ──────────────────────────────────────────────────────────────

function parseLogEntries(raw: string | null): SessionLogEntry[] {
  if (!raw) return [];
  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        return {
          ts: typeof parsed.ts === "number" ? parsed.ts : Date.now(),
          type: typeof parsed.type === "string" ? parsed.type : "log",
          phase: parsed.phase
            ? coercePhase(parsed.phase)
            : null,
          text: typeof parsed.text === "string" ? parsed.text : "",
        };
      } catch {
        return null;
      }
    })
    .filter((e): e is SessionLogEntry => e !== null)
    .slice(-MAX_LOG_ENTRIES);
}

function buildConsoleTail(logEntries: SessionLogEntry[]): string | null {
  const lines = logEntries.map((e) => e.text).filter(Boolean);
  if (lines.length === 0) return null;
  return lines.slice(-CONSOLE_TAIL_LINES).join("\n");
}

function buildConsoleText(logEntries: SessionLogEntry[]): string {
  return logEntries.map((e) => e.text).join("\n");
}

// ─── Preview URL helpers ──────────────────────────────────────────────────────

function resolvePreviewUrl(
  sandbox: Sandbox,
  ports: number[]
): { url: string | null; status: PreviewStatus } {
  const port = ports[0];
  if (!port) return { url: null, status: "not-ready" };

  try {
    const url = sandbox.domain(port);
    return { url, status: "ready" };
  } catch {
    return { url: null, status: "not-ready" };
  }
}

// ─── Task state reconciliation ────────────────────────────────────────────────

/**
 * Poll the sandbox filesystem and command state to determine the latest
 * task status. Returns an updated TaskRecord.
 */
async function reconcileTask(
  sandbox: Sandbox,
  task: SessionTaskRecord
): Promise<SessionTaskRecord> {
  const updated = { ...task };

  // Already terminal
  if (
    task.status === "complete" ||
    task.status === "failed" ||
    task.status === "stopped"
  ) {
    return updated;
  }

  const now = Date.now();
  updated.status = "running";
  updated.phase = "running";

  // Check result file first (authoritative)
  const result = await readTaskResult(sandbox, task.taskFileId);
  if (result) {
    updated.status = coerceStatus(result.status);
    updated.phase = coercePhase(result.status);
    updated.result = result.result ?? null;
    updated.completedAt = now;
    updated.updatedAt = now;
    return updated;
  }

  // Check logs for phase updates
  const logRaw = await readTaskLogs(sandbox, task.taskFileId);
  if (logRaw) {
    const entries = parseLogEntries(logRaw);
    const lastEntry = [...entries].reverse().find((e) => e.phase);
    if (lastEntry?.phase) {
      updated.phase = lastEntry.phase;
      updated.status = phaseToStatus(lastEntry.phase);
    }
    if (entries.length > 0) {
      updated.lastLogAt = entries[entries.length - 1].ts;
    }
    updated.updatedAt = now;
  }

  // Check command exit state (catches runner crashes)
  const cmdState = await readTaskCommandState(sandbox, task.cmdId);
  if (cmdState.exitCode !== null && cmdState.exitCode !== 0) {
    const errorMsg =
      cmdState.stderr?.trim() ||
      `Runner exited with code ${cmdState.exitCode}`;
    updated.status = "failed";
    updated.phase = "failed";
    updated.error = errorMsg;
    updated.completedAt = now;
    updated.updatedAt = now;
  } else if (cmdState.exitCode === 0 && updated.status !== "complete") {
    // Command exited cleanly but no result file — treat as complete with empty result
    updated.status = "complete";
    updated.phase = "complete";
    updated.result = updated.result ?? "(completed)";
    updated.completedAt = updated.completedAt ?? now;
    updated.updatedAt = now;
  }

  return updated;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Build the full task response for a specific task token.
 */
export async function buildTaskResponse(
  req: Request,
  sandbox: Sandbox,
  session: SessionToken,
  taskId: string
): Promise<TaskResponse> {
  const taskData = decodeTaskToken(taskId);
  const taskFileId = taskData.taskFileId;
  const cmdId = taskData.cmdId;

  const baseTask: SessionTaskRecord = {
    taskId,
    taskFileId,
    cmdId,
    prompt: "",
    status: "running",
    phase: "running",
    phaseDetail: null,
    createdAt: taskData.createdAt,
    updatedAt: Date.now(),
    completedAt: null,
    lastLogAt: null,
    result: null,
    error: null,
  };

  const task = await reconcileTask(sandbox, baseTask);
  const logRaw = await readTaskLogs(sandbox, taskFileId);
  const logEntries = parseLogEntries(logRaw);

  const { url: previewUrl, status: previewStatus } = resolvePreviewUrl(
    sandbox,
    session.ports
  );

  // Refresh session token TTL
  const freshSessionId = encodeSessionToken(session);
  const sandboxUrl = buildSandboxUrl(req, session.viewToken);

  return {
    taskId,
    sandboxId: sandbox.sandboxId,
    sessionId: freshSessionId,
    blueprintSlug: null,
    status: task.status,
    phase: task.phase,
    phaseDetail: task.phaseDetail,
    isComplete:
      task.status === "complete" ||
      task.status === "failed" ||
      task.status === "stopped",
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    completedAt: task.completedAt,
    result: task.result,
    previewUrl,
    previewStatus,
    consoleTail: buildConsoleTail(logEntries),
    sandboxUrl,
    errorCode: task.status === "failed" ? "task_failed" : null,
    recoveryAction: task.status === "failed" ? "retry" : "none",
    error: task.error,
  };
}

/**
 * Build a stopped-sandbox task response when the sandbox can't be reached.
 */
export function buildStoppedTaskResponse(
  req: Request,
  session: SessionToken,
  taskId: string
): TaskResponse {
  const sandboxUrl = buildSandboxUrl(req, session.viewToken);
  return {
    taskId,
    sandboxId: session.sandboxId,
    sessionId: encodeSessionToken(session),
    blueprintSlug: null,
    status: "stopped",
    phase: "stopped",
    phaseDetail: "Sandbox is no longer running.",
    isComplete: true,
    createdAt: null,
    updatedAt: null,
    completedAt: null,
    result: null,
    previewUrl: null,
    previewStatus: "not-ready",
    consoleTail: null,
    sandboxUrl,
    errorCode: "sandbox_stopped",
    recoveryAction: "start_new",
    error: "Sandbox is no longer running.",
  };
}

/**
 * Build the full session view response.
 * Used by GET /api/sandboxes/[sessionKey] and the MCP get_sandbox tool.
 */
export async function buildSessionView(
  req: Request,
  sandbox: Sandbox,
  session: SessionToken
): Promise<SessionViewResponse> {
  const state = (await readSessionState(sandbox)) ?? createEmptySessionState(session);
  const sandboxUrl = buildSandboxUrl(req, session.viewToken);

  // Reconcile all non-terminal tasks
  const reconciledTasks = await Promise.all(
    state.tasks.map((task) => reconcileTask(sandbox, task))
  );

  const currentTask =
    reconciledTasks.find(
      (t) => t.status === "accepted" || t.status === "running"
    ) ?? null;
  const latestTask = reconciledTasks[reconciledTasks.length - 1] ?? null;

  let allLogEntries: SessionLogEntry[] = [];
  if (latestTask) {
    const logRaw = await readTaskLogs(sandbox, latestTask.taskFileId);
    allLogEntries = parseLogEntries(logRaw);
  }

  const { url: previewUrl, status: previewStatus } = resolvePreviewUrl(
    sandbox,
    session.ports
  );

  const overallStatus: TaskStatus =
    currentTask?.status ??
    latestTask?.status ??
    "complete";
  const overallPhase: TaskPhase =
    currentTask?.phase ?? latestTask?.phase ?? "complete";

  return {
    sessionKey: session.sessionKey,
    sandboxId: sandbox.sandboxId,
    sandboxUrl,
    blueprintSlug: null,
    status: overallStatus,
    phase: overallPhase,
    phaseDetail: currentTask?.phaseDetail ?? latestTask?.phaseDetail ?? null,
    currentTaskId: currentTask?.taskId ?? null,
    latestPrompt: latestTask?.prompt ?? null,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    previewUrl,
    previewStatus,
    result: latestTask?.result ?? null,
    error: latestTask?.error ?? null,
    consoleText: buildConsoleText(allLogEntries),
    consoleTail: buildConsoleTail(allLogEntries),
    logEntries: allLogEntries,
    tasks: reconciledTasks.map(
      (t): SessionViewTask => ({
        taskId: t.taskId,
        prompt: t.prompt,
        status: t.status,
        phase: t.phase,
        phaseDetail: t.phaseDetail,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        completedAt: t.completedAt,
        result: t.result,
        error: t.error,
      })
    ),
  };
}
