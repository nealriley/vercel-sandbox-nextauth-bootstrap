# Agents Guide

This document gives AI coding agents the context needed to work effectively in this codebase.

## What this project is

A Next.js application template for building services that create and manage isolated compute environments using [Vercel Sandboxes](https://vercel.com/docs/sandbox). The central abstraction is a **blueprint** — a typed object that defines what code runs inside a sandbox and how to bootstrap it. The template ships with a web dashboard, a REST API, and a full MCP server so AI agents can manage sandboxes directly.

## External services required

| Service | Purpose | Credential variables |
|---|---|---|
| **Vercel** | Creates and manages sandbox VMs | `VERCEL_ACCESS_TOKEN` (local dev only — auto-injected on Vercel deployments) |
| **Upstash Redis** | Session ownership records and MCP OAuth tokens | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| **GitHub OAuth App** | Web sign-in via next-auth v4 | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` |
| **AI provider** | Optional — for testing the MCP server with a real agent | Any MCP-compatible client (e.g. Claude) |

**Setting up each service:**

- **Vercel**: Create an account at [vercel.com](https://vercel.com). For local dev, generate a personal access token at [vercel.com/account/tokens](https://vercel.com/account/tokens).
- **Upstash Redis**: Create a free database at [console.upstash.com](https://console.upstash.com). Copy the REST URL and REST token from the database details page.
- **GitHub OAuth App**: Go to [github.com/settings/developers](https://github.com/settings/developers) → New OAuth App. Set the callback URL to `{PUBLIC_APP_URL}/api/auth/callback/github`. Copy the client ID and generate a client secret.

## Local setup

```bash
git clone https://github.com/your-org/vercel-sandbox-template
cd vercel-sandbox-template
pnpm install
cp .env.example .env.local
# Fill in .env.local, then:
pnpm dev
```

Generate the three random secrets with `openssl rand -hex 32` — one each for `API_KEY`, `CONTROL_TOKEN_SECRET`, and `AUTH_SECRET`.

## Architecture

### State storage

Two stores, strict separation:

- **Redis** — ownership records (which user owns which sandbox) and MCP OAuth tokens/codes/clients. Nothing else.
- **Sandbox filesystem** — all task state: JSONL log files (`/sandbox/.task-{id}.log.jsonl`) and result files (`/sandbox/.task-{id}.result.json`). The control plane reads these on every poll. There is no push mechanism.

### Tokens

Three HMAC-SHA256 signed token types, all defined in `lib/tokens.ts`:

| Prefix | Carries | TTL |
|---|---|---|
| `ses_` | Sandbox ID, owner, ports, view token | 2 hours |
| `tsk_` | Full session token + detached command ID + task file ID | 2 hours (refreshed on each poll) |
| `view_` | Minimal public credential for sandbox view pages | 12 hours |

Every decode verifies the signature and checks expiry. Tampered or expired tokens return `400`.

### Auth surfaces

All three resolve to `{ userId, userLogin }` before any domain logic runs:

- **GitHub OAuth** — `getWebsiteUser()` in `auth.ts`
- **API key** — `validateApiKey()` in `lib/auth.ts`. All API key callers use the sentinel `userId: "api_key"` (single-tenant design).
- **MCP OAuth** — `verifyMcpAccessToken()` in `lib/mcp-auth.ts`, then `getMcpOwnerFromAuth(extra)` in the MCP route. The `extra.ownerUserId` and `extra.ownerLogin` fields are the cross-boundary contract between these two functions.

### Sandbox creation flow

`createSandboxTask()` in `lib/sandbox-service.ts`:

1. `Sandbox.create()` — provisions the VM with the specified runtime, vCPUs, ports, and timeout
2. `blueprint.bootstrap(sandbox, options)` — runs setup (install deps, write config, etc.)
3. `blueprint.buildRunnerScript(options)` — generates a Node.js ESM script
4. `startSandboxTask()` — writes the script to `/sandbox/.task-{taskFileId}.mjs` and runs it detached
5. Writes the ownership record to Redis and returns a `TaskResponse` with signed session and task tokens

### Task polling

`GET /api/tasks/{taskToken}` calls `buildTaskResponse()` in `lib/session-state.ts`, which:
1. Reads the result file — authoritative; if present, task is done
2. Reads the JSONL log file — for current phase if result not yet written
3. Checks command exit code via `sandbox.getCommand(cmdId)` — catches runner crashes

## Key files

| File | Role |
|---|---|
| `lib/blueprints.ts` | **Primary extension point.** `Blueprint` interface and `BLUEPRINTS` registry. |
| `lib/sandbox-service.ts` | Sandbox lifecycle — `createSandboxTask`, `stopSandboxTask`, `restoreSessionToken`. |
| `lib/sandbox-runner.ts` | Runner script generation, file path helpers, `startSandboxTask`. |
| `lib/session-state.ts` | State machine — reads sandbox filesystem, builds `TaskResponse` and `SessionViewResponse`. |
| `lib/session-ownership.ts` | Redis ownership records — `touchOwnedSession`, `listOwnedSessions`, `getOwnedSession`. |
| `lib/mcp-auth.ts` | Complete MCP OAuth 2.0 — register, authorize, token exchange, refresh, revoke, verify. |
| `lib/tokens.ts` | HMAC-SHA256 signed tokens — encode and decode for `ses_`, `tsk_`, `view_`. |
| `lib/types.ts` | All shared TypeScript types — source of truth for data shapes. |
| `auth.ts` | GitHub OAuth via next-auth v4 — `getWebsiteUser()`, `requireWebsiteUser()`. |
| `app/api/[transport]/route.ts` | MCP endpoint with all 6 tool registrations. The `[transport]` segment must be `mcp`. |
| `app/api/sandboxes/route.ts` | POST create / GET list — `resolveCallerIdentity()` handles dual auth. |

## Runner script contract

Every runner script written to the sandbox must produce two outputs:

**Log entries** — append one JSON object per line to `/sandbox/.task-{taskFileId}.log.jsonl`:
```json
{ "ts": 1234567890, "type": "info", "text": "Starting...", "phase": "running" }
```
Valid `phase` values: `queued` | `booting` | `running` | `complete` | `failed` | `stopped`

**Result file** — write once to `/sandbox/.task-{taskFileId}.result.json`:
```json
{ "result": "Output text here", "status": "complete", "completedAt": 1234567890 }
```
Valid `status` values: `complete` | `failed`

The `buildRunnerPreamble()` function in `lib/sandbox-runner.ts` generates `writeLog()` and `writeResult()` helpers that handle this automatically.

## How to extend

**Adding a blueprint:**
1. Implement the `Blueprint` interface in `lib/blueprints.ts`
2. Add it to the `BLUEPRINTS` array in the same file
3. Optionally update the `create_sandbox` tool description in `app/api/[transport]/route.ts`

**Adding an MCP tool:**
1. Call `server.registerTool()` inside the `createMcpHandler` callback in `app/api/[transport]/route.ts`
2. Call `getMcpOwnerFromAuth(extra)` to get the authenticated owner identity
3. Add the tool to the docs table in `app/docs/mcp/page.tsx`

**Adding an API route:**
1. Call the appropriate auth helper at the top of the handler
2. Return `401` immediately if the caller is not authenticated
3. Export `runtime = "nodejs"`, `dynamic = "force-dynamic"`, and `maxDuration = 60`

## Verification

After any change:

```bash
pnpm typecheck   # Must exit clean — zero errors, zero warnings
pnpm build       # Verify the production build succeeds
```

The project uses strict TypeScript (`"strict": true`). Avoid `any`. All token and Redis types must be explicit.
