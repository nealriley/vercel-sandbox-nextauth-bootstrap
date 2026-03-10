/**
 * GET /api/health — Startup configuration check.
 *
 * Returns a JSON report of all required environment variables and services.
 * Use this to verify your deployment is configured correctly.
 */
import { getWebsiteAuthConfigurationError } from "@/auth";
import { assertRedisConfiguration } from "@/lib/redis";
import { assertTokenConfiguration } from "@/lib/tokens";
import { getAllBlueprints } from "@/lib/blueprints";

interface HealthCheck {
  name: string;
  status: "ok" | "error";
  detail: string;
}

function tryCheck(
  name: string,
  fn: () => void,
  okDetail: string
): HealthCheck {
  try {
    fn();
    return { name, status: "ok", detail: okDetail };
  } catch (error) {
    return {
      name,
      status: "error",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function envCheck(name: string, ...envNames: string[]): HealthCheck {
  const found = envNames.find((k) => process.env[k]?.trim());
  if (found) {
    return { name, status: "ok", detail: `${found} is configured.` };
  }
  return {
    name,
    status: "error",
    detail: `Required variable not set. Expected one of: ${envNames.join(", ")}.`,
  };
}

export async function GET() {
  const checks: HealthCheck[] = [
    tryCheck(
      "token_signing",
      assertTokenConfiguration,
      "Token signing secrets are configured."
    ),
    tryCheck(
      "redis",
      assertRedisConfiguration,
      "Redis configuration is present."
    ),
    {
      name: "website_auth",
      status: getWebsiteAuthConfigurationError() ? "error" : "ok",
      detail:
        getWebsiteAuthConfigurationError() ??
        "GitHub OAuth is configured.",
    },
    envCheck("api_key", "API_KEY"),
    {
      name: "blueprints",
      status: "ok",
      detail: `${getAllBlueprints().length} blueprint(s) registered: ${getAllBlueprints()
        .map((b) => b.slug)
        .join(", ")}.`,
    },
  ];

  const status = checks.some((c) => c.status === "error") ? "error" : "ok";

  return Response.json(
    { status, timestamp: new Date().toISOString(), checks },
    { status: status === "ok" ? 200 : 500, headers: { "Cache-Control": "no-store" } }
  );
}
