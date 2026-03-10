/**
 * Session ownership — Redis-backed records that track which sandboxes a user owns.
 *
 * Data model:
 *   session:{sessionKey}              → SessionOwnershipRecord  (TTL: 7 days)
 *   user_sessions:{userId}            → sorted set of sessionKeys by updatedAt
 *   user_sandbox:{userId}:{sandboxId} → sessionKey index       (TTL: 7 days)
 */
import type {
  AuthProvider,
  OwnedSandboxStatus,
  SessionOwnershipRecord,
  SessionToken,
} from "./types.js";
import { getRedis } from "./redis.js";

type OwnershipRedis = {
  del(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, options?: { ex?: number }): Promise<unknown>;
  zadd(key: string, input: { score: number; member: string }): Promise<unknown>;
  zrange(
    key: string,
    start: number,
    stop: number,
    options?: { rev?: boolean }
  ): Promise<unknown[]>;
};

const OWNERSHIP_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const MAX_LISTED_SESSIONS = 100;

// ─── Key helpers ──────────────────────────────────────────────────────────────

function sessionKey(sessionKey: string): string {
  return `session:${sessionKey}`;
}
function userSessionsKey(userId: string): string {
  return `user_sessions:${userId}`;
}
function userSandboxKey(userId: string, sandboxId: string): string {
  return `user_sandbox:${userId}:${sandboxId}`;
}

// ─── Write ────────────────────────────────────────────────────────────────────

/**
 * Create or update the ownership record for a session.
 * Also maintains the user's session index (sorted set) and sandbox → session lookup.
 */
export async function touchOwnedSession(args: {
  session: SessionToken;
  updatedAt: number;
  latestPrompt: string | null;
  status: OwnedSandboxStatus;
  blueprintSlug?: string | null;
  createdVia?: AuthProvider;
}): Promise<SessionOwnershipRecord> {
  return touchOwnedSessionInRedis(getRedis(), args);
}

export async function touchOwnedSessionInRedis(
  redis: OwnershipRedis,
  args: {
    session: SessionToken;
    updatedAt: number;
    latestPrompt: string | null;
    status: OwnedSandboxStatus;
    blueprintSlug?: string | null;
    createdVia?: AuthProvider;
  }
): Promise<SessionOwnershipRecord> {
  const existing = await redis.get<SessionOwnershipRecord>(
    sessionKey(args.session.sessionKey)
  );

  const record: SessionOwnershipRecord = {
    sessionKey: args.session.sessionKey,
    ownerUserId: args.session.ownerUserId,
    ownerLogin: args.session.ownerLogin,
    sandboxId: args.session.sandboxId,
    blueprintSlug: args.blueprintSlug ?? existing?.blueprintSlug ?? null,
    runtime: args.session.runtime,
    ports: args.session.ports,
    createdAt: existing?.createdAt ?? args.session.createdAt,
    updatedAt: args.updatedAt,
    latestViewToken: args.session.viewToken,
    latestPrompt: args.latestPrompt ?? existing?.latestPrompt ?? null,
    status: args.status,
    createdVia: args.createdVia ?? existing?.createdVia ?? "github",
  };

  await redis.set(sessionKey(args.session.sessionKey), record, {
    ex: OWNERSHIP_TTL_SECONDS,
  });
  await redis.zadd(userSessionsKey(args.session.ownerUserId), {
    score: record.updatedAt,
    member: args.session.sessionKey,
  });
  await redis.set(
    userSandboxKey(args.session.ownerUserId, args.session.sandboxId),
    args.session.sessionKey,
    { ex: OWNERSHIP_TTL_SECONDS }
  );
  await redis.expire(
    userSessionsKey(args.session.ownerUserId),
    OWNERSHIP_TTL_SECONDS
  );

  return record;
}

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function getOwnedSession(
  sKey: string
): Promise<SessionOwnershipRecord | null> {
  return getRedis().get<SessionOwnershipRecord>(sessionKey(sKey));
}

export async function listOwnedSessions(
  userId: string
): Promise<SessionOwnershipRecord[]> {
  return listOwnedSessionsInRedis(getRedis(), userId);
}

export async function listOwnedSessionsInRedis(
  redis: OwnershipRedis,
  userId: string
): Promise<SessionOwnershipRecord[]> {
  const keys =
    ((await redis.zrange(userSessionsKey(userId), 0, MAX_LISTED_SESSIONS - 1, {
      rev: true,
    })) as string[] | null) ?? [];

  if (keys.length === 0) return [];

  const records = await Promise.all(
    keys.map((k: string) =>
      redis.get<SessionOwnershipRecord>(sessionKey(k))
    )
  );

  return records.filter(
    (r): r is SessionOwnershipRecord => r != null && r.ownerUserId === userId
  );
}

export async function findOwnedSessionBySandboxId(
  userId: string,
  sandboxId: string
): Promise<SessionOwnershipRecord | null> {
  const redis = getRedis();

  // Fast path: check sandbox → session index
  const indexedKey = await redis.get<string>(userSandboxKey(userId, sandboxId));
  if (indexedKey) {
    const record = await redis.get<SessionOwnershipRecord>(sessionKey(indexedKey));
    if (
      record &&
      record.ownerUserId === userId &&
      record.sandboxId === sandboxId
    ) {
      return record;
    }
    await redis.del(userSandboxKey(userId, sandboxId));
  }

  // Slow path: scan all sessions
  const records = await listOwnedSessionsInRedis(redis, userId);
  const match = records.find((r) => r.sandboxId === sandboxId) ?? null;
  if (match) {
    await redis.set(userSandboxKey(userId, sandboxId), match.sessionKey, {
      ex: OWNERSHIP_TTL_SECONDS,
    });
  }

  return match;
}
