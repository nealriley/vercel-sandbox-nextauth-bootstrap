# Vercel Sandbox Template

A Next.js template for building services that create and manage isolated compute environments using [Vercel Sandboxes](https://vercel.com/docs/sandbox). Ships with a web dashboard, a REST API, and a full MCP server so AI agents can create and control sandboxes directly.

## What's included

- **Web dashboard** — sign in with GitHub, create sandboxes, view live task output
- **REST API** — create, list, view, and stop sandboxes; poll task status
- **MCP server** — 6 tools for AI agents, authenticated via OAuth 2.0 with PKCE
- **Three auth surfaces** — GitHub OAuth (web users), API key (`X-Api-Key` header), MCP OAuth (AI agents)
- **Blueprints** — a typed interface for defining what code runs inside each sandbox
- **Interactive API docs** — Scalar UI at `/docs/api`, OpenAPI 3.1 spec at `/api/openapi.json`
- **MCP tool docs** — parameter reference at `/docs/mcp`

## Prerequisites

You need accounts and credentials from four services before running this project.

### 1. Vercel

Create an account at [vercel.com](https://vercel.com).

For **local development**, generate a personal access token at [vercel.com/account/tokens](https://vercel.com/account/tokens). On Vercel deployments, sandbox credentials are injected automatically — no token needed.

### 2. Upstash Redis

Create a free Redis database at [console.upstash.com](https://console.upstash.com).

After creating the database, open its details page and copy:
- **REST URL** → `UPSTASH_REDIS_REST_URL`
- **REST Token** → `UPSTASH_REDIS_REST_TOKEN`

### 3. GitHub OAuth App

Go to [github.com/settings/developers](https://github.com/settings/developers) → **New OAuth App** and fill in:
- **Homepage URL**: `http://localhost:3000`
- **Authorization callback URL**: `http://localhost:3000/api/auth/callback/github`

Click **Register application**, then copy:
- **Client ID** → `AUTH_GITHUB_ID`
- **Client Secret** (click Generate) → `AUTH_GITHUB_SECRET`

### 4. AI provider (optional)

To test the MCP server with a real AI agent, you need a client that supports MCP — such as [Claude](https://claude.ai) (Anthropic) or any MCP-compatible tool. The template itself does not call any AI APIs; an AI API key is only needed if your blueprints make AI calls.

## Setup

```bash
# 1. Clone and install
git clone https://github.com/your-org/vercel-sandbox-template
cd vercel-sandbox-template
pnpm install

# 2. Copy the environment file
cp .env.example .env.local
```

Open `.env.local` and fill in every value. Generate the three random secrets with:

```bash
openssl rand -hex 32   # run once each for API_KEY, CONTROL_TOKEN_SECRET, AUTH_SECRET
```

Then start the dev server:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Environment variables

| Variable | Description |
|---|---|
| `PUBLIC_APP_URL` | Full public URL. Use `http://localhost:3000` locally. |
| `VERCEL_ACCESS_TOKEN` | Vercel personal access token. Local dev only — auto-injected on Vercel. |
| `API_KEY` | Shared secret for `X-Api-Key` header auth. Generate with `openssl rand -hex 32`. |
| `CONTROL_TOKEN_SECRET` | Master HMAC-SHA256 signing secret for all token types. Generate with `openssl rand -hex 32`. |
| `AUTH_SECRET` | next-auth session secret. Generate with `openssl rand -hex 32`. |
| `AUTH_GITHUB_ID` | GitHub OAuth App client ID. |
| `AUTH_GITHUB_SECRET` | GitHub OAuth App client secret. |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL. |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST token. |

## Deploy to Vercel

```bash
vercel deploy
```

In your Vercel project settings, add every environment variable **except** `VERCEL_ACCESS_TOKEN` (Vercel injects it automatically). Set `PUBLIC_APP_URL` to your deployment URL, e.g. `https://your-app.vercel.app`.

Update your GitHub OAuth App's **Authorization callback URL** to `https://your-app.vercel.app/api/auth/callback/github`.

## Connecting an AI agent

Point any MCP-compatible client at your deployment:

```
https://your-app.vercel.app/api/mcp
```

The client discovers OAuth metadata automatically. The user signs in with GitHub, approves access, and the client receives an access token. No server-side configuration is needed.

**Available MCP tools:**

| Tool | Description |
|---|---|
| `list_blueprints` | List available sandbox blueprints |
| `list_sandboxes` | List the caller's owned sandboxes |
| `create_sandbox` | Create a new sandbox from a blueprint |
| `get_sandbox` | Get the status, logs, and result of a sandbox |
| `stop_sandbox` | Stop an owned sandbox |
| `read_sandbox_file` | Read a UTF-8 file from a running sandbox |

Full parameter docs at `/docs/mcp`.

## Authentication

All three surfaces resolve to a caller identity (`userId`, `userLogin`) before any domain logic runs.

**GitHub OAuth** — sign in at `/signin`. Session cookie sent automatically by the browser. Routes call `getWebsiteUser()` or `requireWebsiteUser()` from `auth.ts`.

**API key** — pass `X-Api-Key: <API_KEY>` as a request header. All API key callers share a single ownership namespace (`userId: "api_key"`). Suitable for trusted backend services calling your own deployment.

**MCP OAuth 2.0** — full Authorization Code flow with PKCE (S256). Clients register dynamically, redirect users through the GitHub sign-in and consent page, and exchange codes for bearer tokens.

## Customizing blueprints

A **blueprint** defines what runs inside a sandbox. Edit `lib/blueprints.ts` to replace the included `hello-world` example.

Each blueprint implements two methods:

- **`bootstrap(sandbox, options)`** — runs once after the sandbox is created. Install dependencies, write config files, or prepare the environment.
- **`buildRunnerScript(options)`** — returns a Node.js ESM script that runs as the task. The script writes JSONL log entries and a final result file so the control plane can poll progress.

Use `buildShellCommandRunnerScript()` from `lib/sandbox-runner.ts` for simple shell commands, or write a fully custom ESM script.

## Project structure

```
├── app/
│   ├── api/
│   │   ├── [transport]/route.ts          # POST /api/mcp — MCP endpoint
│   │   ├── sandboxes/route.ts            # POST create / GET list
│   │   ├── sandboxes/[sessionToken]/     # GET view, POST stop
│   │   ├── tasks/[taskToken]/route.ts    # GET poll task status
│   │   ├── health/route.ts               # GET health check
│   │   ├── openapi.json/route.ts         # GET OpenAPI 3.1 spec
│   │   └── mcp/oauth/                    # MCP OAuth 2.0 endpoints
│   ├── .well-known/                      # OAuth discovery endpoints
│   ├── connect/mcp/authorize/            # MCP consent page
│   ├── docs/                             # API and MCP docs pages
│   ├── sandboxes/[viewToken]/            # Sandbox view page
│   ├── signin/                           # GitHub sign-in page
│   └── page.tsx                          # Dashboard
├── lib/
│   ├── blueprints.ts                     # Blueprint interface and registry
│   ├── sandbox-service.ts                # createSandboxTask, stopSandboxTask
│   ├── sandbox-runner.ts                 # Runner script generation and task launch
│   ├── session-state.ts                  # State machine — reads sandbox filesystem
│   ├── session-ownership.ts              # Redis ownership records
│   ├── mcp-auth.ts                       # MCP OAuth 2.0 implementation
│   ├── openapi.ts                        # OpenAPI 3.1 spec builder
│   ├── tokens.ts                         # HMAC-SHA256 signed tokens (ses_, tsk_, view_)
│   ├── auth.ts                           # API key validation
│   ├── redis.ts                          # Upstash Redis singleton
│   ├── url.ts                            # URL builders
│   ├── route-errors.ts                   # Error response helpers
│   ├── types.ts                          # Shared TypeScript types
│   └── utils.ts                          # Shared utilities
└── auth.ts                               # GitHub OAuth via next-auth v4
```

## API reference

Interactive docs at `/docs/api`. Full spec at `/api/openapi.json`.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/sandboxes` | GitHub or API key | Create a sandbox |
| `GET` | `/api/sandboxes` | GitHub or API key | List owned sandboxes |
| `GET` | `/api/sandboxes/{sessionToken}` | GitHub | Get sandbox view |
| `POST` | `/api/sandboxes/{sessionToken}/stop` | GitHub | Stop a sandbox |
| `GET` | `/api/tasks/{taskToken}` | Token (self-auth) | Poll task status |
| `POST` | `/api/mcp` | MCP OAuth bearer | MCP tool calls |
| `GET` | `/api/health` | None | Health check |

## Development commands

```bash
pnpm dev        # Start the dev server at http://localhost:3000
pnpm typecheck  # TypeScript type check (must pass clean)
pnpm build      # Production build
```

## License

MIT
