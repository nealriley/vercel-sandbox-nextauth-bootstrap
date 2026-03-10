/**
 * Sandbox view — accessible via a signed view token.
 *
 * The view token is embedded in the sandbox URL. It's short-lived (12 h)
 * but can be refreshed by the owner. The page is read-only for public viewers.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { Sandbox } from "@vercel/sandbox";
import { getWebsiteUser } from "@/auth";
import { buildSessionView } from "@/lib/session-state";
import { decodeViewToken, encodeSessionToken } from "@/lib/tokens";
import { getOwnedSession } from "@/lib/session-ownership";
import { isInvalidTokenError } from "@/lib/route-errors";
import type { SessionToken } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sandbox — Sandbox Service" };

export default async function SandboxViewPage({
  params,
}: {
  params: Promise<{ viewToken: string }>;
}) {
  const { viewToken } = await params;

  // Decode the view token
  let viewData;
  try {
    viewData = decodeViewToken(decodeURIComponent(viewToken));
  } catch (error) {
    const isTokenError = isInvalidTokenError(error);
    return (
      <div style={{ maxWidth: 560 }}>
        <div className="page-heading">
          <h1>Sandbox not found</h1>
        </div>
        <div className="alert alert--error">
          {isTokenError
            ? "This sandbox link has expired or is invalid."
            : "Unable to load sandbox."}
        </div>
        <div style={{ marginTop: "1rem" }}>
          <Link href="/" className="button button--ghost">
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  // Load ownership record and rebuild session token
  const record = await getOwnedSession(viewData.sessionKey);

  // Check if the current user is the owner (for stop button)
  const user = await getWebsiteUser();
  const isOwner = user?.id === viewData.ownerUserId;

  if (!record) {
    return (
      <div style={{ maxWidth: 560 }}>
        <div className="page-heading">
          <h1>Sandbox not found</h1>
        </div>
        <div className="alert alert--error">Session record not found.</div>
        <Link href="/" className="button button--ghost" style={{ marginTop: "1rem" }}>
          Back to dashboard
        </Link>
      </div>
    );
  }

  // If sandbox is stopped, show static stopped view
  if (record.status === "stopped") {
    return (
      <div>
        <div className="page-heading">
          <h1>
            {record.blueprintSlug ?? "Sandbox"}{" "}
            <span className="badge badge--stopped">stopped</span>
          </h1>
          <p>This sandbox is no longer running.</p>
        </div>
        <div className="kv-list" style={{ marginBottom: "1rem" }}>
          <div className="kv-list__item">
            <span className="kv-list__key">Sandbox ID</span>
            <span>{record.sandboxId}</span>
          </div>
          {record.latestPrompt && (
            <div className="kv-list__item">
              <span className="kv-list__key">Last task</span>
              <span>{record.latestPrompt}</span>
            </div>
          )}
        </div>
        <Link href="/" className="button button--ghost">
          Back to dashboard
        </Link>
      </div>
    );
  }

  // Build a session token for the stop form action
  const session: SessionToken = {
    sessionKey: record.sessionKey,
    sandboxId: record.sandboxId,
    runtime: record.runtime,
    ports: record.ports,
    createdAt: record.createdAt,
    viewToken: record.latestViewToken,
    ownerUserId: record.ownerUserId,
    ownerLogin: record.ownerLogin,
  };

  let freshSessionToken: string | null = null;
  try {
    freshSessionToken = encodeSessionToken(session);
  } catch {
    // Token signing not configured — stop button will be hidden
  }

  // Try to get live sandbox state
  let view;
  try {
    const sandbox = await Sandbox.get({ sandboxId: record.sandboxId });
    view = await buildSessionView({ url: "/" } as Request, sandbox, session);
    view.blueprintSlug = record.blueprintSlug;
  } catch {
    view = null;
  }

  if (!view) {
    return (
      <div style={{ maxWidth: 560 }}>
        <div className="page-heading">
          <h1>Sandbox unavailable</h1>
        </div>
        <div className="alert alert--error">
          Sandbox is not reachable. It may have stopped.
        </div>
        <Link href="/" className="button button--ghost" style={{ marginTop: "1rem" }}>
          Back to dashboard
        </Link>
      </div>
    );
  }

  const statusClass = `badge badge--${
    view.status === "complete"
      ? "complete"
      : view.status === "failed"
        ? "failed"
        : view.status === "running"
          ? "running"
          : "stopped"
  }`;

  return (
    <div>
      <div
        className="page-heading"
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
        }}
      >
        <div>
          <h1>
            {view.blueprintSlug ?? "Sandbox"}{" "}
            <span className={statusClass}>{view.phase}</span>
          </h1>
          {view.latestPrompt && <p>{view.latestPrompt}</p>}
        </div>
        {isOwner && view.status !== "stopped" && freshSessionToken && (
          <form
            action={`/api/sandboxes/${encodeURIComponent(freshSessionToken)}/stop`}
            method="POST"
          >
            <button type="submit" className="button button--danger">
              Stop
            </button>
          </form>
        )}
      </div>

      {view.previewUrl && (
        <div className="card" style={{ marginBottom: "1rem" }}>
          <div className="card__header">
            <span className="card__title">Preview</span>
            <a
              href={view.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="button button--ghost"
            >
              Open
            </a>
          </div>
          <p style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
            {view.previewUrl}
          </p>
        </div>
      )}

      {view.result && (
        <div className="card" style={{ marginBottom: "1rem" }}>
          <div className="card__header">
            <span className="card__title">Result</span>
          </div>
          <pre className="console">{view.result}</pre>
        </div>
      )}

      {view.consoleText && (
        <div className="card" style={{ marginBottom: "1rem" }}>
          <div className="card__header">
            <span className="card__title">Console</span>
          </div>
          <pre className="console">{view.consoleText}</pre>
        </div>
      )}

      <div className="kv-list" style={{ marginBottom: "1.5rem" }}>
        <div className="kv-list__item">
          <span className="kv-list__key">Sandbox ID</span>
          <span>{view.sandboxId}</span>
        </div>
        <div className="kv-list__item">
          <span className="kv-list__key">Runtime</span>
          <span>{record.runtime}</span>
        </div>
        {view.createdAt && (
          <div className="kv-list__item">
            <span className="kv-list__key">Created</span>
            <span>{new Date(view.createdAt).toLocaleString()}</span>
          </div>
        )}
      </div>

      <Link href="/" className="button button--ghost">
        Back to dashboard
      </Link>
    </div>
  );
}
