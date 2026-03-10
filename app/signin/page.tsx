import type { Metadata } from "next";
import { getWebsiteUser, isWebsiteAuthConfigured } from "@/auth";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in — Sandbox Service" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const params = await searchParams;

  // Already signed in — redirect to callback or home
  if (isWebsiteAuthConfigured()) {
    const user = await getWebsiteUser();
    if (user) {
      const callbackUrl =
        params.callbackUrl && params.callbackUrl.startsWith("/")
          ? params.callbackUrl
          : "/";
      redirect(callbackUrl);
    }
  }

  const callbackParam = params.callbackUrl
    ? `?callbackUrl=${encodeURIComponent(params.callbackUrl)}`
    : "";

  if (!isWebsiteAuthConfigured()) {
    return (
      <div style={{ maxWidth: 400 }}>
        <div className="page-heading">
          <h1>Sign in</h1>
        </div>
        <div className="alert alert--error">
          GitHub OAuth is not configured. Set AUTH_GITHUB_ID, AUTH_GITHUB_SECRET,
          and AUTH_SECRET in your environment.
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 400 }}>
      <div className="page-heading">
        <h1>Sign in</h1>
        <p>Sign in to create and manage sandboxes.</p>
      </div>
      <div className="card">
        <a
          href={`/api/auth/signin/github${callbackParam}`}
          className="button button--primary"
          style={{ width: "100%", justifyContent: "center" }}
        >
          Continue with GitHub
        </a>
      </div>
    </div>
  );
}
