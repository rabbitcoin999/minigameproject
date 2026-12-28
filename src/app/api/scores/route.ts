import { NextRequest } from 'next/server'
import { getSession } from '@/lib/auth/session'
import { scoreSubmissionSchema } from '@/lib/validation/schema'
import { validateScoreRules, computeMinElapsedMs } from '@/lib/validation/score-rules'
import { getGameByKey } from '@/lib/database/queries'
import { submitScore } from '@/lib/database/scores'
import { checkDailyGoals } from '@/lib/database/goals'
import { rateLimit, getClientIp } from '@/lib/auth/rate-limit'

import {
  apiSuccess,
  apiError,
  zodErrorResponse,
  unauthorizedResponse,
  rateLimitResponse,
  serverErrorResponse,
} from '@/lib/api/response'

const REJECTIONS = {
  invalid_session: ['Invalid game session.', 422, 'INVALID_GAME_SESSION'],
  session_used: ['This game session has already been submitted.', 409, 'SESSION_ALREADY_USED'],
  session_expired: ['This game session has expired.', 422, 'SESSION_EXPIRED'],
  game_unavailable: ['This game is currently unavailable.', 403, 'GAME_INACTIVE'],
  invalid_score: ['Invalid score submission.', 422, 'SCORE_REJECTED'],
  too_fast: ['Score is implausible for the time since the game started.', 422, 'SCORE_REJECTED'],
} as const

export async function POST(request: NextRequest) {
  try {
    const session = await getSession()
    if (!session) {
      return unauthorizedResponse('You must be logged in to submit a score.')
    }

    // Rate limit: 60 score submissions per minute per player (increased for gameplay flow)
    const limit = await rateLimit(`score:${session.playerId}`, 60, 60 * 1000)
    if (!limit.allowed) {
      return rateLimitResponse(limit.resetAt, limit.unavailable)
    }

    // Also rate limit by IP to prevent one IP flooding with many accounts
    const ipLimit = await rateLimit(`score-ip:${getClientIp(request.headers)}`, 240, 60 * 1000)
    if (!ipLimit.allowed) {
      return rateLimitResponse(ipLimit.resetAt, ipLimit.unavailable)
    }

    const body = await request.json().catch(() => null)
    if (!body) {
      return apiError('Invalid JSON body', 400, 'INVALID_BODY')
    }

    const parsed = scoreSubmissionSchema.safeParse(body)
    if (!parsed.success) {
      return zodErrorResponse(parsed.error)
    }

    const { gameKey, score, completionTime, difficulty, durationMs, sessionToken } = parsed.data

    // Verify the game exists and is active
    const game = await getGameByKey(gameKey)
    if (!game) {
      return apiError('Game not found.', 404, 'GAME_NOT_FOUND')
    }
    if (!game.is_active) {
      return apiError('This game is currently unavailable.', 403, 'GAME_INACTIVE')
    }

    // Server-side game-specific validation (anti-cheat)
    const validation = validateScoreRules({
      gameKey,
      score,
      completionTime: completionTime ?? null,
      difficulty: difficulty ?? null,
      playDurationMs: durationMs,
    })

    if (!validation.valid) {
      return apiError(validation.reason ?? 'Invalid score submission.', 422, 'SCORE_REJECTED')
    }

    // Session checks, consumption, score insert and stats happen in one DB transaction.
    const result = await submitScore({
      playerId: session.playerId,
      gameId: game.id,
      sessionToken,
      score,
      completionTime: completionTime ?? null,
      difficulty: difficulty ?? null,
      playDurationMs: durationMs,
      minElapsedMs: computeMinElapsedMs({
        gameKey,
        score,
        completionTime: completionTime ?? null,
        playDurationMs: durationMs,
      }),
    })

    if (result.status !== 'ok') {
      const [message, status, code] = REJECTIONS[result.status]
      return apiError(message, status, code)
    }

    try {
      await checkDailyGoals(session.playerId, gameKey, score, completionTime ?? null)
    } catch (goalError) {
      console.warn(`Daily goal check failed after score submission:`, goalError)
    }

    return apiSuccess(
      {
        scoreId: result.scoreId,
        isNewPersonalBest: result.isNewPersonalBest,
        previousBest: result.previousBest,
        submittedScore: score,
      },
      201
    )
  } catch (err) {
    console.error('Score submission error:', err)
    return serverErrorResponse('Failed to save score. Please try again.')
  }
}
