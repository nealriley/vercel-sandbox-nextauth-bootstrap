/**
 * Sandbox runner — script generation and task management.
 *
 * The "runner" is a Node.js ESM script that gets written to the sandbox
 * filesystem and executed with `node --input-type=module` in detached mode.
 * It writes structured JSONL log entries and a final result file so the
 * control plane can poll progress without a persistent connection.
 *
 * File layout inside the sandbox:
 *   /sandbox/.task-{taskFileId}.mjs          ← the runner script
 *   /sandbox/.task-{taskFileId}.log.jsonl    ← JSONL log entries (appended)
 *   /sandbox/.task-{taskFileId}.result.json  ← final result (written once)
 */
import type { Sandbox } from "@vercel/sandbox";

// ─── Public constants ─────────────────────────────────────────────────────────

export const SANDBOX_BASE_PATH = "/sandbox";
export const MAX_RUNNER_RUNTIME_MS = 20 * 60 * 1000; // 20 min hard limit

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AgentCommandState {
  exitCode: number | null;
  stdout: string | null;
  stderr: string | null;
}

export interface TaskResultPayload {
  result: string;
  status: "complete" | "failed";
}

// ─── File path helpers ────────────────────────────────────────────────────────

export function taskScriptPath(taskFileId: string): string {
  return `${SANDBOX_BASE_PATH}/.task-${taskFileId}.mjs`;
}

export function taskLogPath(taskFileId: string): string {
  return `${SANDBOX_BASE_PATH}/.task-${taskFileId}.log.jsonl`;
}

export function taskResultPath(taskFileId: string): string {
  return `${SANDBOX_BASE_PATH}/.task-${taskFileId}.result.json`;
}

export function sessionStatePath(): string {
  return `${SANDBOX_BASE_PATH}/.session.json`;
}

// ─── Sandbox file reads ───────────────────────────────────────────────────────

export async function readTaskLogs(
  sandbox: Pick<Sandbox, "readFileToBuffer">,
  taskFileId: string
): Promise<string | null> {
  try {
    const buf = await sandbox.readFileToBuffer({ path: taskLogPath(taskFileId) });
    if (!buf) return null;
    return Buffer.isBuffer(buf) ? buf.toString("utf-8") : Buffer.from(buf).toString("utf-8");
  } catch {
    return null;
  }
}

export async function readTaskResult(
  sandbox: Pick<Sandbox, "readFileToBuffer">,
  taskFileId: string
): Promise<TaskResultPayload | null> {
  try {
    const buf = await sandbox.readFileToBuffer({
      path: taskResultPath(taskFileId),
    });
    if (!buf) return null;
    const raw = Buffer.isBuffer(buf) ? buf.toString("utf-8") : Buffer.from(buf).toString("utf-8");
    return JSON.parse(raw) as TaskResultPayload;
  } catch {
    return null;
  }
}

export async function readTaskCommandState(
  sandbox: Pick<Sandbox, "getCommand">,
  cmdId: string
): Promise<AgentCommandState> {
  try {
    // getCommand takes the cmdId string directly
    const cmd = await sandbox.getCommand(cmdId);
    return {
      exitCode: cmd.exitCode ?? null,
      stdout: null,
      stderr: null,
    };
  } catch {
    return { exitCode: null, stdout: null, stderr: null };
  }
}

// ─── Script generation ────────────────────────────────────────────────────────

/**
 * Shared boilerplate injected into every runner script.
 * Provides writeLog() and writeResult() helpers that the task body uses.
 */
function buildRunnerPreamble(taskFileId: string): string {
  const logPath = JSON.stringify(taskLogPath(taskFileId));
  const resultPath = JSON.stringify(taskResultPath(taskFileId));

  return `
import { appendFileSync, writeFileSync } from "node:fs";
import { execSync, spawnSync } from "node:child_process";

const LOG_PATH = ${logPath};
const RESULT_PATH = ${resultPath};

function writeLog(type, text, phase) {
  const entry = JSON.stringify({ ts: Date.now(), type, text, phase: phase ?? null });
  try { appendFileSync(LOG_PATH, entry + "\\n"); } catch {}
}

function writeResult(result, status) {
  const payload = JSON.stringify({ result, status, completedAt: Date.now() });
  try { writeFileSync(RESULT_PATH, payload); } catch {}
}

// Unhandled rejection guard
process.on("unhandledRejection", (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  writeLog("error", msg, "failed");
  writeResult("Error: " + msg, "failed");
  process.exit(1);
});

writeLog("info", "Runner started", "booting");
`;
}

/**
 * Build a simple shell-command runner.
 * The command is run with spawnSync and its stdout becomes the result.
 *
 * @example
 *   buildShellCommandRunnerScript({
 *     taskFileId: "abc123",
 *     cmd: "echo",
 *     args: ["Hello, World!"],
 *   });
 */
export function buildShellCommandRunnerScript(options: {
  taskFileId: string;
  cmd: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
}): string {
  const { taskFileId, cmd, args = [], cwd, env } = options;

  const cmdLiteral = JSON.stringify(cmd);
  const argsLiteral = JSON.stringify(args);
  const cwdLiteral = cwd ? JSON.stringify(cwd) : "undefined";
  const envLiteral = env
    ? JSON.stringify(env)
    : "undefined";

  return `
${buildRunnerPreamble(taskFileId)}

writeLog("info", "Running: ${cmd}", "running");

const result = spawnSync(${cmdLiteral}, ${argsLiteral}, {
  cwd: ${cwdLiteral},
  env: ${envLiteral} != null ? { ...process.env, ...${envLiteral} } : process.env,
  encoding: "utf-8",
  maxBuffer: 10 * 1024 * 1024,
});

if (result.error) {
  const msg = result.error.message;
  writeLog("error", msg, "failed");
  writeResult("Error: " + msg, "failed");
  process.exit(1);
}

const output = (result.stdout ?? "").trim();
const errOutput = (result.stderr ?? "").trim();

if (errOutput) {
  writeLog("stderr", errOutput, "running");
}

if (result.status !== 0) {
  const msg = errOutput || ("Command exited with code " + result.status);
  writeLog("error", msg, "failed");
  writeResult("Error: " + msg, "failed");
  process.exit(1);
}

writeLog("info", output || "(no output)", "complete");
writeResult(output || "(no output)", "complete");
`.trim();
}

// ─── Task launch ─────────────────────────────────────────────────────────────

/**
 * Write a runner script to the sandbox and start it in detached mode.
 * Returns the command ID (cmdId) for polling via sandbox.getCommand().
 */
export async function startSandboxTask(
  sandbox: Sandbox,
  script: string,
  taskFileId: string
): Promise<string> {
  const scriptPath = taskScriptPath(taskFileId);

  await sandbox.writeFiles([
    {
      path: scriptPath,
      content: Buffer.from(script),
    },
  ]);

  const command = await sandbox.runCommand({
    cmd: "node",
    args: [scriptPath],
    detached: true,
  });

  return command.cmdId;
}
