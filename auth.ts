/**
 * Website auth — GitHub OAuth via next-auth v4.
 *
 * Provides:
 *   - getWebsiteUser()      — returns the signed-in user or null (server-side)
 *   - requireWebsiteUser()  — redirects to /signin if not signed in
 *   - getAuthOptions()      — next-auth options used by the [...nextauth] route
 */
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth/next";
import type { NextAuthOptions, Session } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { firstNonEmpty } from "./lib/utils.js";

export interface WebsiteUser {
  id: string;
  login: string | null;
  name: string | null;
  email: string | null;
  image: string | null;
}

function getGithubConfig() {
  const clientId = firstNonEmpty(
    process.env.AUTH_GITHUB_ID,
    process.env.GITHUB_ID
  );
  const clientSecret = firstNonEmpty(
    process.env.AUTH_GITHUB_SECRET,
    process.env.GITHUB_SECRET
  );
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function getWebsiteAuthConfigurationError(): string | null {
  const missing: string[] = [];
  if (!firstNonEmpty(process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET)) {
    missing.push("AUTH_SECRET");
  }
  if (!firstNonEmpty(process.env.AUTH_GITHUB_ID, process.env.GITHUB_ID)) {
    missing.push("AUTH_GITHUB_ID");
  }
  if (
    !firstNonEmpty(process.env.AUTH_GITHUB_SECRET, process.env.GITHUB_SECRET)
  ) {
    missing.push("AUTH_GITHUB_SECRET");
  }
  if (missing.length === 0) return null;
  return `Website auth is not fully configured. Missing: ${missing.join(", ")}.`;
}

export function isWebsiteAuthConfigured(): boolean {
  return getWebsiteAuthConfigurationError() === null;
}

export class WebsiteAuthConfigurationError extends Error {
  override name = "WebsiteAuthConfigurationError";
}

export function assertWebsiteAuthConfigured() {
  const issue = getWebsiteAuthConfigurationError();
  if (issue) throw new WebsiteAuthConfigurationError(issue);
}

export function getAuthOptions(): NextAuthOptions {
  assertWebsiteAuthConfigured();

  const secret = firstNonEmpty(
    process.env.AUTH_SECRET,
    process.env.NEXTAUTH_SECRET
  )!;
  const github = getGithubConfig()!;

  return {
    secret,
    session: { strategy: "jwt" },
    pages: { signIn: "/signin" },
    providers: [
      GitHubProvider({
        clientId: github.clientId,
        clientSecret: github.clientSecret,
      }),
    ],
    callbacks: {
      async jwt({ token, profile }) {
        if (profile && typeof profile === "object") {
          const login =
            "login" in profile && typeof profile.login === "string"
              ? profile.login
              : null;
          if (login) token.login = login;
        }
        return token;
      },
      async session({ session, token }) {
        const s = session as Session & {
          user?: Session["user"] & { id?: string; login?: string | null };
        };
        if (s.user) {
          s.user.id = token.sub ?? "";
          s.user.login =
            typeof token.login === "string" ? token.login : null;
        }
        return s;
      },
    },
  };
}

/**
 * Returns the current next-auth session, or null if not signed in.
 *
 * Named `auth()` for brevity. Note: this is a next-auth v4 wrapper around
 * `getServerSession()` — it is NOT the next-auth v5 `auth()` export pattern.
 * Do not confuse the two if upgrading to next-auth v5 in the future.
 */
export async function auth() {
  assertWebsiteAuthConfigured();
  return getServerSession(getAuthOptions());
}

export function extractWebsiteUser(session: Session | null): WebsiteUser | null {
  const user = session?.user as
    | (Session["user"] & { id?: string; login?: string | null })
    | undefined;
  if (!user?.id) return null;
  return {
    id: user.id,
    login: user.login ?? null,
    name: user.name ?? null,
    email: user.email ?? null,
    image: user.image ?? null,
  };
}

export async function getWebsiteUser(): Promise<WebsiteUser | null> {
  return extractWebsiteUser(await auth());
}

export async function requireWebsiteUser(callbackPath = "/") {
  assertWebsiteAuthConfigured();
  const user = await getWebsiteUser();
  if (user) return user;
  redirect(`/signin?callbackUrl=${encodeURIComponent(callbackPath)}`);
}
