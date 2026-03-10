/**
 * Upstash Redis singleton.
 *
 * Accepts UPSTASH_REDIS_REST_URL/TOKEN or Vercel KV aliases (KV_URL / KV_REST_API_TOKEN).
 */
import { Redis } from "@upstash/redis";
import { firstNonEmpty } from "./utils.js";

let client: Redis | null = null;

function getRedisConfig() {
  const url = firstNonEmpty(
    process.env.UPSTASH_REDIS_REST_URL,
    process.env.KV_REST_API_URL,
    process.env.KV_URL
  );
  const token = firstNonEmpty(
    process.env.UPSTASH_REDIS_REST_TOKEN,
    process.env.KV_REST_API_TOKEN
  );

  if (!url || !token) {
    throw new Error(
      "Missing Redis configuration. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN or KV_URL + KV_REST_API_TOKEN."
    );
  }

  return { url, token };
}

export function assertRedisConfiguration(): void {
  getRedisConfig();
}

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(getRedisConfig());
  }
  return client;
}
