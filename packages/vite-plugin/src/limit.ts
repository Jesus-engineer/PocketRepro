export const maxRequestsPerWindow = 30
export const rateLimitWindowMs = 60_000
const unknownAddress = 'unknown'

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number }

export function createRateLimiter(
  now = Date.now,
  limit = maxRequestsPerWindow,
  windowMs = rateLimitWindowMs,
) {
  const windows = new Map<string, { count: number; resetAt: number }>()

  return {
    check(address: string | undefined): RateLimitResult {
      const current = now()
      for (const [key, entry] of windows) {
        if (entry.resetAt <= current) windows.delete(key)
      }

      const key = address || unknownAddress
      const entry = windows.get(key)
      if (!entry) {
        windows.set(key, { count: 1, resetAt: current + windowMs })
        return { allowed: true }
      }
      if (entry.count >= limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - current) / 1000))
        return { allowed: false, retryAfterSeconds }
      }
      entry.count += 1
      return { allowed: true }
    },
    get size() {
      return windows.size
    },
  }
}
