# Claude Code Guide

## What this project is

A Next.js template for building services that create and manage [Vercel Sandboxes](https://vercel.com/docs/sandbox). The template ships ready-to-deploy with:

- A web dashboard (GitHub OAuth sign-in, sandbox management)
- A REST API (create, list, view, and stop sandboxes; poll task status)
- A full MCP server (6 tools, OAuth 2.0 with PKCE)
- A **Blueprint** system — the primary extension point for defining what runs inside sandboxes

The intended use case is building AI-powered or general-purpose compute services where clients (web users, API callers, or AI agents) can request sandboxed tasks and poll for results.

## External services required

This project depends on four external services. Help the user set them up if they haven't already.

### Vercel
Required for sandbox creation. The `@vercel/sandbox` SDK calls the Vercel API.
- Create an account at [vercel.com](https://vercel.com)
- For **local dev**: generate a personal access token at [vercel.com/account/tokens](https://vercel.com/account/tokens) → set as `VERCEL_ACCESS_TOKEN`
- On **Vercel deployments**: credentials are injected automatically — `VERCEL_ACCESS_TOKEN` is not needed

### Upstash Redis
The only persistent store. Holds session ownership records and MCP OAuth tokens.
- Create a free database at [console.upstash.com](https://console.upstash.com)
- From the database page, copy the **REST URL** → `UPSTASH_REDIS_REST_URL` and **REST Token** → `UPSTASH_REDIS_REST_TOKEN`

### GitHub OAuth App
Used for web sign-in via next-auth v4.
- Go to [github.com/settings/developers](https://github.com/settings/developers) → **New OAuth App**
- Set **Authorization callback URL** to `{PUBLIC_APP_URL}/api/auth/callback/github`
- Copy **Client ID** → `AUTH_GITHUB_ID` and generate a **Client Secret** → `AUTH_GITHUB_SECRET`

### AI provider (optional)
The template is an MCP server — it does not call AI APIs itself. An AI provider is needed only to test the MCP tools with a real agent, or if you build a blueprint that makes AI API calls from inside a sandbox.

## Local setup

```bash
git clone https://github.com/your-org/vercel-sandbox-template
cd vercel-sandbox-template
pnpm install
cp .env.example .env.local
```

Fill in `.env.local`. Generate the three random secrets:

```bash
openssl rand -hex 32   # use once each for API_KEY, CONTROL_TOKEN_SECRET, AUTH_SECRET
```

| Variable | Value |
|---|---|
| `PUBLIC_APP_URL` | `http://localhost:3000` |
| `VERCEL_ACCESS_TOKEN` | Vercel personal access token |
| `API_KEY` | Random 32-byte hex string |
| `CONTROL_TOKEN_SECRET` | Random 32-byte hex string |
| `AUTH_SECRET` | Random 32-byte hex string |
| `AUTH_GITHUB_ID` | GitHub OAuth App client ID |
| `AUTH_GITHUB_SECRET` | GitHub OAuth App client secret |
| `UPSTASH_REDIS_REST_URL` | Upstash database REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash database REST token |

```bash
pnpm dev   # http://localhost:3000
```

## Architecture

**Two state stores, strict separation:**
- **Redis** — session ownership records and MCP OAuth tokens/codes/clients. Nothing else.
- **Sandbox filesystem** — all task state. The runner script writes JSONL log entries to `/sandbox/.task-{id}.log.jsonl` and a result file to `/sandbox/.task-{id}.result.json`. The control plane reads these files on every poll request.

**Three signed token types** (`lib/tokens.ts`, HMAC-SHA256):
- `ses_` — session token: carries sandbox ID, owner, ports, view token (2h TTL)
- `tsk_` — task token: carries session + detached command ID + task file ID (2h TTL, refreshed on each poll)
- `view_` — view token: minimal public credential for sandbox view pages (12h TTL)

**Three auth surfaces** — all resolve to `{ userId, userLogin }` before domain logic:
- `getWebsiteUser()` in `auth.ts` — GitHub OAuth session cookie
- `validateApiKey()` in `lib/auth.ts` — `X-Api-Key` header; sentinel `userId: "api_key"`
- `verifyMcpAccessToken()` in `lib/mcp-auth.ts` → `getMcpOwnerFromAuth(extra)` in the MCP route — MCP OAuth bearer

**Sandbox creation** (`lib/sandbox-service.ts → createSandboxTask`):
1. `Sandbox.create()` — provision the VM
2. `blueprint.bootstrap()` — install deps, write config
3. `blueprint.buildRunnerScript()` — generate the ESM task script
4. `startSandboxTask()` — write the script to the sandbox and run it detached
5. Write ownership record to Redis; return signed tokens in the `TaskResponse`

**Task polling** — `GET /api/tasks/{taskToken}` reads the sandbox filesystem on every request: result file first (authoritative), then log file (for phase), then command exit code (for crash detection).

## Key files

| File | Role |
|---|---|
| `lib/blueprints.ts` | **Primary extension point** — `Blueprint` interface and `BLUEPRINTS` registry |
| `lib/sandbox-service.ts` | `createSandboxTask`, `stopSandboxTask`, `restoreSessionToken` |
| `lib/sandbox-runner.ts` | Runner script helpers and `startSandboxTask` |
| `lib/session-state.ts` | State machine — reads sandbox filesystem, builds API response shapes |
| `lib/session-ownership.ts` | Redis ownership records |
| `lib/mcp-auth.ts` | Complete MCP OAuth 2.0 (register, authorize, token, revoke, verify) |
| `lib/tokens.ts` | Encode and decode `ses_`, `tsk_`, `view_` tokens |
| `lib/types.ts` | All shared TypeScript types — source of truth |
| `auth.ts` | GitHub OAuth — `getWebsiteUser()`, `requireWebsiteUser()` |
| `app/api/[transport]/route.ts` | MCP endpoint — all 6 tool registrations |
| `app/api/sandboxes/route.ts` | POST create / GET list — `resolveCallerIdentity()` for dual auth |

## Patterns to follow

**Adding a blueprint:** implement `Blueprint` in `lib/blueprints.ts`, add to `BLUEPRINTS`. Optionally update the `create_sandbox` description in `app/api/[transport]/route.ts` and the docs in `app/docs/mcp/page.tsx`.

**Adding an MCP tool:** call `server.registerTool()` in the `createMcpHandler` callback, call `getMcpOwnerFromAuth(extra)` for the owner identity, add a row to `app/docs/mcp/page.tsx`.

**Adding an API route:** call the auth helper first, return `401` immediately on failure, export `runtime = "nodejs"`, `dynamic = "force-dynamic"`, and `maxDuration = 60`.

**Runner script contract:** every script must append JSONL log entries and write one result file. Use `buildShellCommandRunnerScript()` from `lib/sandbox-runner.ts` for shell commands, or write a custom ESM script using `buildRunnerPreamble()` for the `writeLog`/`writeResult` helpers.

## After making changes

```bash
pnpm typecheck   # Must exit clean — zero errors
pnpm build       # Verify production build
```

The project uses `"strict": true`. No `any`. All token and Redis payload types must be explicit.
