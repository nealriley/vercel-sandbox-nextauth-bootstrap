/**
 * HMAC-SHA256 signed tokens with TTLs and prefixes.
 *
 * Token types:
 *   ses_   Session token — embeds sandbox / ownership context
 *   tsk_   Task token   — embeds session + detached command ID
 *   view_  View token   — minimal public-facing sandbox link credential
 *
 * All types fall back to CONTROL_TOKEN_SECRET when their specific secret is
 * not set. Generate secrets with: openssl rand -hex 32
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SessionToken, TaskToken, ViewToken } from "./types.js";
import { firstNonEmpty } from "./utils.js";

interface TokenEnvelope<T> {
  v: 1;
  iat: number;
  exp: number;
  data: T;
}

export class TokenConfigurationError extends Error {
  override name = "TokenConfigurationError";
}

const SESSION_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 h
const TASK_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 h
const VIEW_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 h

function requireSecret(description: string, envNames: string[]): string {
  const secret = firstNonEmpty(
    ...envNames.map((name) => process.env[name])
  );
  if (secret) return secret;
  throw new TokenConfigurationError(
    `Missing ${description}. Set ${envNames.join(" or ")}.`
  );
}

const getSessionSecret = () =>
  requireSecret("session token secret", [
    "SESSION_TOKEN_SECRET",
    "CONTROL_TOKEN_SECRET",
  ]);

const getTaskSecret = () =>
  requireSecret("task token secret", [
    "TASK_TOKEN_SECRET",
    "CONTROL_TOKEN_SECRET",
  ]);

const getViewSecret = () =>
  requireSecret("view token secret", [
    "VIEW_TOKEN_SECRET",
    "CONTROL_TOKEN_SECRET",
  ]);

function toBase64Url(data: unknown): string {
  return Buffer.from(JSON.stringify(data)).toString("base64url");
}

function fromBase64Url<T>(value: string): T {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf-8")) as T;
}

function sign(prefix: string, payload: string, getSecret: () => string): string {
  return createHmac("sha256", getSecret())
    .update(`${prefix}.${payload}`)
    .digest("base64url");
}

function encode<T>(
  prefix: string,
  data: T,
  ttlMs: number,
  getSecret: () => string
): string {
  const now = Date.now();
  const envelope: TokenEnvelope<T> = { v: 1, iat: now, exp: now + ttlMs, data };
  const payload = toBase64Url(envelope);
  return `${prefix}${payload}.${sign(prefix, payload, getSecret)}`;
}

function decode<T>(token: string, prefix: string, getSecret: () => string): T {
  if (!token.startsWith(prefix)) throw new Error("Invalid token prefix");

  const raw = token.slice(prefix.length);
  const sep = raw.lastIndexOf(".");
  if (sep <= 0) throw new Error("Invalid token format");

  const payload = raw.slice(0, sep);
  const signature = raw.slice(sep + 1);
  const expected = sign(prefix, payload, getSecret);

  const provided = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (
    provided.length !== expectedBuf.length ||
    !timingSafeEqual(provided, expectedBuf)
  ) {
    throw new Error("Invalid token signature");
  }

  const envelope = fromBase64Url<TokenEnvelope<T>>(payload);
  if (envelope.v !== 1) throw new Error("Unsupported token version");
  if (envelope.exp < Date.now()) throw new Error("Token expired");

  return envelope.data;
}

// ─── Public API ────────────────────────────────────────────────────────────────

export function encodeSessionToken(data: SessionToken): string {
  return encode("ses_", data, SESSION_TOKEN_TTL_MS, getSessionSecret);
}
export function decodeSessionToken(token: string): SessionToken {
  return decode<SessionToken>(token, "ses_", getSessionSecret);
}

export function encodeTaskToken(data: TaskToken): string {
  return encode("tsk_", data, TASK_TOKEN_TTL_MS, getTaskSecret);
}
export function decodeTaskToken(token: string): TaskToken {
  return decode<TaskToken>(token, "tsk_", getTaskSecret);
}

export function encodeViewToken(data: ViewToken): string {
  return encode("view_", data, VIEW_TOKEN_TTL_MS, getViewSecret);
}
export function decodeViewToken(token: string): ViewToken {
  return decode<ViewToken>(token, "view_", getViewSecret);
}

export function isTokenConfigurationError(
  error: unknown
): error is TokenConfigurationError {
  return (
    error instanceof TokenConfigurationError ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      error.name === TokenConfigurationError.name)
  );
}

export function assertTokenConfiguration(): void {
  getSessionSecret();
  getTaskSecret();
  getViewSecret();
}
