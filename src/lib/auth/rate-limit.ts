// Rate limiting backed by shared storage (Supabase Postgres, migration 0014),
// so limits hold across all serverless instances. Server-only.
//
// Failure behaviour is FAIL CLOSED: if the store cannot be reached, the
// request is rejected with 503. Every protected endpoint needs the same
// database anyway, and failing open would remove brute-force protection.

import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from '../database/supabase.ts'

const STORE_TIMEOUT_MS = 3_000

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: number
  /** true when the shared store could not be consulted */
  unavailable: boolean
}

export async function rateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .rpc('consume_rate_limit', {
        // Hashed so raw IP addresses are not stored.
        p_key: createHash('sha256').update(identifier).digest('hex'),
        p_max: maxRequests,
        p_window_ms: windowMs,
      })
      .abortSignal(AbortSignal.timeout(STORE_TIMEOUT_MS))

    const row = (data as Array<{ allowed: boolean; remaining: number; reset_at: string }> | null)?.[0]
    if (error || !row) throw new Error(error?.message ?? 'empty rate limit response')

    return {
      allowed: row.allowed,
      remaining: row.remaining,
      resetAt: new Date(row.reset_at).getTime(),
      unavailable: false,
    }
  } catch (err) {
    console.error('Rate limit store unavailable:', err instanceof Error ? err.message : err)
    return { allowed: false, remaining: 0, resetAt: Date.now() + 30_000, unavailable: true }
  }
}

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  return headers.get('x-real-ip') ?? 'unknown'
}
