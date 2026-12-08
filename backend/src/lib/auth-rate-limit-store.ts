import { createHmac } from "node:crypto";

export type RateLimitResult = { count: number; retryAfter: number };
export type ConsumeRateLimit = (path: string, address: string, limit: number) => Promise<RateLimitResult>;

// One script keeps increment and expiry atomic across serverless instances.
// Denied requests do not extend the window or grow the counter indefinitely.
export const AUTH_LIMIT_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('SET', KEYS[1], 1, 'PX', ARGV[1])
  return {1, tonumber(ARGV[1])}
end
if count < tonumber(ARGV[2]) + 1 then
  count = redis.call('INCR', KEYS[1])
end
return {count, ttl}
`;

export async function consumeRedisAuthLimit(
  path: string, address: string, limit: number,
  config = process.env,
  request: typeof fetch = fetch,
): Promise<RateLimitResult> {
  const endpoint = config.UPSTASH_REDIS_REST_URL?.trim();
  const token = config.UPSTASH_REDIS_REST_TOKEN?.trim();
  const secret = config.AUTH_RATE_LIMIT_SECRET || config.JWT_SECRET;
  if (!endpoint || !token || !secret) throw new Error("Rate limiter configuration missing");
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid Redis REST endpoint");
  }
  const namespace = config.AUTH_RATE_LIMIT_PREFIX || `appointment:${config.VERCEL_ENV || config.NODE_ENV || "development"}:auth:v1`;
  const digest = createHmac("sha256", secret).update(JSON.stringify([path, address])).digest("hex");
  const response = await request(url.toString(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", AUTH_LIMIT_SCRIPT, 1, `${namespace}:${digest}`, 15 * 60_000, limit]),
    signal: AbortSignal.timeout(2500),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Redis rate limiter unavailable");
  const body: unknown = await response.json();
  const result = body && typeof body === "object" && "result" in body ? body.result : null;
  if (!Array.isArray(result) || result.length !== 2 ||
      !Number.isInteger(result[0]) || result[0] < 1 ||
      !Number.isFinite(result[1]) || result[1] < 0) {
    throw new Error("Invalid Redis rate limit result");
  }
  return { count: result[0], retryAfter: Math.max(1, Math.ceil(result[1] / 1000)) };
}
