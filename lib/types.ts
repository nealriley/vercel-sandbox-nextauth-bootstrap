/**
 * Core TypeScript types for the sandbox service.
 */

export type RuntimeName = "node24" | "node22" | "python3.13";

export type TaskStatus =
  | "accepted"
  | "running"
  | "complete"
  | "failed"
  | "stopped";

export type TaskPhase =
  | "queued"
  | "booting"
  | "running"
  | "complete"
  | "failed"
  | "stopped";

export type PreviewStatus = "not-ready" | "starting" | "ready";

export type TaskErrorCode =
  | "sandbox_busy"
  | "sandbox_stopped"
  | "task_not_found"
  | "task_failed";

export type TaskRecoveryAction = "none" | "wait" | "retry" | "start_new";

export type OwnedSandboxStatus = "active" | "stopped";

export type AuthProvider = "github" | "api_key" | "mcp_oauth";

// ─── Token payloads ──────────────────────────────────────────────────────────

/**
 * Embedded in the session token (ses_…).
 * Contains everything needed to reconnect to an active sandbox.
 */
export interface SessionToken {
  /** Stable logical key for the session (UUID) */
  sessionKey: string;
  /** Vercel Sandbox ID (sb_xxx) */
  sandboxId: string;
  /** Runtime used for this sandbox */
  runtime: RuntimeName;
  /** Ports exposed on the sandbox */
  ports: number[];
  /** Unix timestamp (ms) when the session was created */
  createdAt: number;
  /** Signed view token for public sandbox links */
  viewToken: string;
  /** User ID of the session owner */
  ownerUserId: string;
  /** GitHub login of the owner, if known */
  ownerLogin: string | null;
}

/**
 * Embedded in the task token (tsk_…).
 * Contains everything needed to poll a detached sandbox command.
 */
export interface TaskToken {
  session: SessionToken;
  /** Detached command ID from Sandbox.runCommand({ detached: true }) */
  cmdId: string;
  /** Unique ID used to name the task's log and result files */
  taskFileId: string;
  /** Unix timestamp (ms) when the task was created */
  createdAt: number;
}

/**
 * Embedded in the view token (view_…).
 * Minimal public-facing credential for sandbox view pages.
 */
export interface ViewToken {
  sessionKey: string;
  sandboxId: string;
  ownerUserId: string;
  createdAt: number;
}

// ─── Session / task state ────────────────────────────────────────────────────

export interface SessionTaskRecord {
  taskId: string;
  taskFileId: string;
  cmdId: string;
  prompt: string;
  status: TaskStatus;
  phase: TaskPhase;
  phaseDetail: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  lastLogAt: number | null;
  result: string | null;
  error: string | null;
}

export interface SessionState {
  sessionKey: string;
  ownerUserId: string;
  ownerLogin: string | null;
  runtime: RuntimeName;
  ports: number[];
  createdAt: number;
  updatedAt: number;
  stoppedAt: number | null;
  tasks: SessionTaskRecord[];
}

export interface SessionLogEntry {
  ts: number;
  type: string;
  phase: TaskPhase | null;
  text: string;
}

// ─── API response shapes ─────────────────────────────────────────────────────

/**
 * Returned by task status and sandbox create/continue endpoints.
 */
export interface TaskResponse {
  taskId: string;
  sandboxId: string;
  sessionId: string;
  blueprintSlug: string | null;
  status: TaskStatus;
  phase: TaskPhase;
  phaseDetail: string | null;
  isComplete: boolean;
  createdAt: number | null;
  updatedAt: number | null;
  completedAt: number | null;
  result: string | null;
  previewUrl: string | null;
  previewStatus: PreviewStatus;
  consoleTail: string | null;
  sandboxUrl: string | null;
  errorCode: TaskErrorCode | null;
  recoveryAction: TaskRecoveryAction;
  error: string | null;
}

export interface SessionViewTask {
  taskId: string;
  prompt: string;
  status: TaskStatus;
  phase: TaskPhase;
  phaseDetail: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  result: string | null;
  error: string | null;
}

/**
 * Full session view returned by the sandboxes status endpoint.
 */
export interface SessionViewResponse {
  sessionKey: string;
  sandboxId: string;
  sandboxUrl: string;
  blueprintSlug: string | null;
  status: TaskStatus;
  phase: TaskPhase;
  phaseDetail: string | null;
  currentTaskId: string | null;
  latestPrompt: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  previewUrl: string | null;
  previewStatus: PreviewStatus;
  result: string | null;
  error: string | null;
  consoleText: string;
  consoleTail: string | null;
  logEntries: SessionLogEntry[];
  tasks: SessionViewTask[];
}

// ─── Ownership (Redis) ───────────────────────────────────────────────────────

/**
 * Persisted in Redis to track which sandboxes a user owns.
 */
export interface SessionOwnershipRecord {
  sessionKey: string;
  ownerUserId: string;
  ownerLogin: string | null;
  sandboxId: string;
  blueprintSlug: string | null;
  runtime: RuntimeName;
  ports: number[];
  createdAt: number;
  updatedAt: number;
  latestViewToken: string;
  latestPrompt: string | null;
  status: OwnedSandboxStatus;
  createdVia: AuthProvider;
}


