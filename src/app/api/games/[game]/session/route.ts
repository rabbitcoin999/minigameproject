import { NextRequest } from 'next/server'
import { randomBytes } from 'crypto'
import { getSession } from '@/lib/auth/session'
import { getGameByKey } from '@/lib/database/queries'
import { getSupabaseAdmin } from '@/lib/database/supabase'
import { apiSuccess, apiError, unauthorizedResponse, serverErrorResponse, notFoundResponse, rateLimitResponse } from '@/lib/api/response'
import { rateLimit } from '@/lib/auth/rate-limit'

// Server-issued gameplay session for anti-cheat.
// Every game calls this when a run starts; the returned single-use token is
// REQUIRED to submit that run's score.

// Endless games (and paused tabs) can run for hours.
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

export async function POST(
  request: NextRequest,
  { params }: { params: { game: string } }
) {
  try {
    const session = await getSession()
    if (!session) {
      return unauthorizedResponse()
    }

    const limit = await rateLimit(`session:${session.playerId}`, 120, 60 * 1000)
    if (!limit.allowed) {
      return rateLimitResponse(limit.resetAt, limit.unavailable)
    }

    const { game: gameKey } = params
    const game = await getGameByKey(gameKey)
    if (!game || !game.is_active) {
      return notFoundResponse('Game not found.')
    }

    const supabase = getSupabaseAdmin()
    const token = randomBytes(24).toString('hex')
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()

    const { error } = await supabase.from('game_sessions').insert({
      player_id: session.playerId,
      game_id: game.id,
      session_token: token,
      expires_at: expiresAt,
    })

    if (error) {
      console.error('Game session creation error:', error)
      return serverErrorResponse('Failed to create game session.')
    }

    return apiSuccess({ sessionToken: token, expiresAt }, 201)
  } catch (err) {
    console.error('Game session error:', err)
    return serverErrorResponse()
  }
}
