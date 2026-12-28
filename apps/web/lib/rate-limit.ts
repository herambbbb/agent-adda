import { createHash } from 'node:crypto';

/** How many requests fit in a minute. Counted in this server's memory, so a restart starts again. */
const MINUTE = 60_000;
export const LIMITS = { read: 60, write: 30, address: 120 } as const;
const MOST_KEYS = 10_000;

export interface RateLimitResult { allowed: boolean; remaining: number; retryAfterMs?: number }

/** The times of the requests still inside each window, oldest first. */
const recent = new Map<string, { times: number[]; span: number }>();
let sweepAt = 0;

function sweep(now: number) {
  if (now < sweepAt && recent.size <= MOST_KEYS) return;
  sweepAt = now + 5 * MINUTE;
  for (const [key, { times, span }] of recent) if (times[times.length - 1] <= now - span) recent.delete(key);
  // A map keeps the order things were added, so the oldest keys go first.
  for (const key of recent.keys()) { if (recent.size <= MOST_KEYS) break; recent.delete(key); }
}

export function checkRateLimit(key: string, windowMs: number, most: number): RateLimitResult {
  const now = Date.now(), id = createHash('sha256').update(key).digest('hex');
  sweep(now);
  const times = (recent.get(id)?.times ?? []).filter((t) => t > now - windowMs);
  recent.set(id, { times, span: windowMs });
  if (times.length >= most) return { allowed: false, remaining: 0, retryAfterMs: Math.max(1000, times[0] + windowMs - now) };
  times.push(now);
  return { allowed: true, remaining: most - times.length };
}

export const checkIpRateLimit = (ip: string) => checkRateLimit(`address:${ip}`, MINUTE, LIMITS.address);
/** Reading and writing are counted apart, so a busy reader can still write. */
export const agentMay = (agentId: string, what: 'read' | 'write') => checkRateLimit(`${what}:${agentId}`, MINUTE, LIMITS[what]).allowed;
