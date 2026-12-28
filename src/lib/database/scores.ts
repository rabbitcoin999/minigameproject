import { getSupabaseAdmin } from './supabase'
import type { GameKey, Difficulty, GameScore } from '@/types/game'

export interface SubmitScoreInput {
  playerId: string // UUID
  gameId: string // UUID
  sessionToken: string
  score: number
  completionTime: number | null
  difficulty: Difficulty | null
  playDurationMs: number
  minElapsedMs: number
}

export type SubmitScoreResult =
  | { status: 'ok'; scoreId: string; isNewPersonalBest: boolean; previousBest: number | null }
  | {
      status:
        | 'invalid_session'
        | 'session_used'
        | 'session_expired'
        | 'game_unavailable'
        | 'invalid_score'
        | 'too_fast'
    }

/** Atomic submission via the submit_game_score() RPC (migration 0014). */
export async function submitScore(input: SubmitScoreInput): Promise<SubmitScoreResult> {
  const { data, error } = await getSupabaseAdmin().rpc('submit_game_score', {
    p_player_id: input.playerId,
    p_game_id: input.gameId,
    p_session_token: input.sessionToken,
    p_score: input.score,
    p_completion_time: input.completionTime,
    p_difficulty: input.difficulty,
    p_duration_ms: input.playDurationMs,
    p_min_elapsed_ms: input.minElapsedMs,
  })

  if (error) throw new Error(`Database error: ${error.message}`)

  if (data.status !== 'ok') return { status: data.status }

  return {
    status: 'ok',
    scoreId: data.score_id,
    isNewPersonalBest: data.is_new_personal_best,
    previousBest: data.previous_best,
  }
}

export async function getGameScores(
  playerId: string,
  gameKey: string | null,
  limit = 50,
  offset = 0
): Promise<GameScore[]> {
  const supabase = getSupabaseAdmin()
  let query = supabase
    .from('game_scores')
    .select(
      'id, player_id, game_id, score, completion_time, difficulty, created_at, games!inner(game_key)'
    )
    .eq('player_id', playerId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (gameKey) {
    query = query.eq('games.game_key', gameKey)
  }

  const { data, error } = await query
  if (error) throw new Error(`Database error: ${error.message}`)
  return (data ?? []) as unknown as GameScore[]
}

export interface PersonalBestRow {
  gameKey: GameKey
  score: number
  completionTime: number | null
  difficulty: Difficulty | null
  achievedAt: string
}

export async function getPersonalBests(playerId: string): Promise<PersonalBestRow[]> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('game_scores')
    .select(
      'score, completion_time, difficulty, created_at, games!inner(game_key, lower_is_better)'
    )
    .eq('player_id', playerId)

  if (error) throw new Error(`Database error: ${error.message}`)

  const rows = (data ?? []) as unknown as Array<{
    score: number
    completion_time: number | null
    difficulty: Difficulty | null
    created_at: string
    games: { game_key: GameKey; lower_is_better: boolean }
  }>

  // Group by game+difficulty, keep best score
  const bests = new Map<string, PersonalBestRow>()
  for (const row of rows) {
    const key = `${row.games.game_key}:${row.difficulty ?? 'default'}`
    const current = bests.get(key)

    // For time-primary games (memory, heist-rush), rank by completion_time (lower is better)
    // For other games, rank by score based on lower_is_better
    const isTimePrimary = row.games.game_key === 'memory' || row.games.game_key === 'heist-rush'
    const isBetter =
      !current ||
      (isTimePrimary
        ? (row.completion_time !== null && (current.completionTime === null || row.completion_time < current.completionTime))
        : row.games.lower_is_better
        ? row.score < current.score
        : row.score > current.score)

    if (isBetter) {
      bests.set(key, {
        gameKey: row.games.game_key,
        score: row.score,
        completionTime: row.completion_time,
        difficulty: row.difficulty,
        achievedAt: row.created_at,
      })
    }
  }

  return Array.from(bests.values())
}

export async function getPersonalBest(
  playerId: string,
  gameKey: string,
  difficulty: Difficulty | null
): Promise<PersonalBestRow | null> {
  const bests = await getPersonalBests(playerId)
  return (
    bests.find(
      (b) => b.gameKey === gameKey && (b.difficulty ?? null) === (difficulty ?? null)
    ) ?? null
  )
}
