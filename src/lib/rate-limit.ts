// shortcut: in-memory Map per process, swap for Redis INCR/EXPIRE in multi-instance prod
const requestBuckets = new Map<string, number[]>();
const PRUNE_THRESHOLD = 200;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/** Remove stale keys whose timestamps have all fallen outside the sliding window. */
export function pruneExpiredBuckets(
  windowMs = 60_000,
  now = Date.now(),
): number {
  const windowStart = now - windowMs;
  let removed = 0;
  for (const [key, timestamps] of requestBuckets.entries()) {
    const active = timestamps.filter((ts) => ts > windowStart);
    if (active.length === 0) {
      requestBuckets.delete(key);
      removed += 1;
    } else if (active.length !== timestamps.length) {
      requestBuckets.set(key, active);
    }
  }
  return removed;
}

/** Sliding-window per-key rate limiter with bounded memory pruning. */
export function checkRateLimit(
  key: string,
  limit = 40,
  windowMs = 60_000,
  now = Date.now(),
): RateLimitResult {
  if (requestBuckets.size >= PRUNE_THRESHOLD) {
    pruneExpiredBuckets(windowMs, now);
  }

  const windowStart = now - windowMs;
  const timestamps = (requestBuckets.get(key) ?? []).filter(
    (ts) => ts > windowStart,
  );

  if (timestamps.length >= limit) {
    requestBuckets.set(key, timestamps);
    const oldest = timestamps[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      resetAt: oldest + windowMs,
    };
  }

  timestamps.push(now);
  requestBuckets.set(key, timestamps);

  const oldest = timestamps[0] ?? now;
  return {
    allowed: true,
    remaining: Math.max(0, limit - timestamps.length),
    resetAt: oldest + windowMs,
  };
}

/** Current number of tracked keys in memory (useful for monitoring/tests). */
export function getRateLimitBucketCount(): number {
  return requestBuckets.size;
}

/** Reset in-memory rate limit buckets (intended for automated tests). */
export function clearRateLimits(): void {
  requestBuckets.clear();
}
