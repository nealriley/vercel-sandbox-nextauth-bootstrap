/**
 * Blueprints — the domain layer for this template.
 *
 * A Blueprint defines:
 *   1. What runtime/resources the sandbox gets
 *   2. How to bootstrap the sandbox before the task starts
 *   3. How to build the runner script that runs inside the sandbox
 *
 * ─── How to add your own blueprint ──────────────────────────────────────────
 *
 *   1. Implement the Blueprint interface
 *   2. Add it to the BLUEPRINTS array at the bottom of this file
 *   3. Update the MCP tool descriptions in app/api/[transport]/route.ts
 *
 * The runner script you return from buildRunnerScript() is written to
 * /sandbox/.task-{taskFileId}.mjs and executed with Node.js inside the
 * sandbox. Use buildShellCommandRunnerScript() from sandbox-runner.ts
 * as a starting point, or write a fully custom script.
 */
import type { Sandbox } from "@vercel/sandbox";
import type { RuntimeName } from "./types.js";
import { buildShellCommandRunnerScript } from "./sandbox-runner.js";

export interface Blueprint {
  /** Unique slug used in API requests */
  slug: string;
  /** Human-readable name */
  name: string;
  /** Short description shown in MCP tool listings */
  description: string;
  /** Default runtime (used when the caller doesn't specify one) */
  defaultRuntime: RuntimeName;
  /** Runtimes this blueprint accepts */
  supportedRuntimes: RuntimeName[];
  /** Ports to expose on the sandbox (e.g. [3000] for a web app) */
  ports: number[];
  /** vCPU allocation: 0.5 | 1 | 2 | 4 */
  vcpus: number;
  /** Maximum sandbox lifetime in milliseconds */
  timeoutMs: number;
  /**
   * Runs immediately after sandbox creation, before the task starts.
   * Use this to write config files, install global dependencies, etc.
   */
  bootstrap: (
    sandbox: Sandbox,
    options: { runtime: RuntimeName; environment: Record<string, string> }
  ) => Promise<void>;
  /**
   * Returns the ESM script that will run inside the sandbox as the task.
   * The script must write JSONL log entries and a result file.
   * See buildShellCommandRunnerScript() for a ready-made implementation.
   */
  buildRunnerScript: (options: {
    prompt: string;
    taskFileId: string;
    environment: Record<string, string>;
  }) => string;
}

// ─── Example blueprint ───────────────────────────────────────────────────────
// Replace or extend this with your own domain logic.

const helloWorldBlueprint: Blueprint = {
  slug: "hello-world",
  name: "Hello World",
  description:
    "Echoes the prompt back as the task result. " +
    "Replace this blueprint with your own logic.",
  defaultRuntime: "node24",
  supportedRuntimes: ["node24", "node22", "python3.13"],
  ports: [3000],
  vcpus: 0.5,
  timeoutMs: 5 * 60 * 1000, // 5 minutes

  async bootstrap(_sandbox, _options) {
    // Nothing to bootstrap for this example.
    // Write files, install deps, etc. here:
    //
    // await sandbox.writeFiles([{
    //   path: "/sandbox/config.json",
    //   content: Buffer.from(JSON.stringify({ ...options.environment })),
    // }]);
  },

  buildRunnerScript({ prompt, taskFileId }) {
    // The simplest possible runner: echo the prompt.
    return buildShellCommandRunnerScript({
      taskFileId,
      cmd: "echo",
      args: [prompt || "Hello, World!"],
    });
  },
};

// ─── Blueprint registry ──────────────────────────────────────────────────────
// Add your blueprints to this array.

const BLUEPRINTS: Blueprint[] = [helloWorldBlueprint];

export function getAllBlueprints(): Blueprint[] {
  return BLUEPRINTS;
}

export function getBlueprintBySlug(slug: string): Blueprint | null {
  return BLUEPRINTS.find((b) => b.slug === slug) ?? null;
}

export function getDefaultBlueprint(): Blueprint {
  return BLUEPRINTS[0];
}

export function getBlueprintSlugs(): string[] {
  return BLUEPRINTS.map((b) => b.slug);
}
