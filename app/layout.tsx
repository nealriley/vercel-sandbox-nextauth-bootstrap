import type { Metadata } from "next";
import Link from "next/link";
import { getWebsiteUser, isWebsiteAuthConfigured } from "@/auth";
import "./globals.css";

export const metadata: Metadata = {
  // Update these with your service name and description
  title: "Sandbox Service",
  description: "A Next.js + Vercel Sandbox service with MCP support.",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authConfigured = isWebsiteAuthConfigured();
  const user = authConfigured ? await getWebsiteUser() : null;
  const userLabel = user
    ? `@${user.login ?? user.name ?? user.email ?? user.id}`
    : null;

  return (
    <html lang="en">
      <body>
        <div className="shell">
          <nav className="nav">
            <div className="nav__left">
              <Link href="/" className="nav__brand">
                {/* Replace with your service name */}
                Sandbox Service
              </Link>
              <div className="nav__links">
                <Link href="/" className="nav__link">
                  Dashboard
                </Link>
                <Link href="/docs" className="nav__link">
                  Docs
                </Link>
                <Link href="/connect/mcp/authorize" className="nav__link">
                  Connect MCP
                </Link>
              </div>
            </div>
            <div className="nav__actions">
              {userLabel && (
                <span className="nav__user">{userLabel}</span>
              )}
              {user ? (
                <Link
                  href="/api/auth/signout"
                  className="button button--ghost"
                >
                  Sign out
                </Link>
              ) : authConfigured ? (
                <Link href="/signin" className="button button--primary">
                  Sign in
                </Link>
              ) : null}
            </div>
          </nav>
          <main className="shell__content">{children}</main>
        </div>
      </body>
    </html>
  );
}
