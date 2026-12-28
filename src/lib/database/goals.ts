import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from './supabase'
import { GAMES } from '@/config/games'
import type { DailyGoalView } from '@/types/api'

type GoalMetric = DailyGoalView['metricType']

interface DailyGoalRow {
  id: string
  metric_type: GoalMetric
  target_score: number
  completed_at: string | null
  games: {
    game_key: DailyGoalView['gameKey']
    name: string
    lower_is_better: boolean
  }
}

const COMPLETION_TIME_GAMES = new Set(['memory', 'heist-rush'])

const TARGET_RANGES: Record<string, [number, number]> = {
  snake: [100, 300],
  '2048': [500, 2000],
  memory: [20000, 50000],
  reaction: [300, 450],
  'whack-a-mole': [30, 70],
  runner: [200, 600],
  'brick-blast': [200, 800],
  racing: [60000, 90000],
  'tank-fight': [200, 1000],
  'tone-drop': [50, 80],
  'heist-rush': [40000, 80000],
  'sky-brawl': [500, 2000],
  // Realistic play tops out around ~20-22 catches (dev's near-perfect best is 19);
  // the server-side maxScore of 200 is only an anti-cheat bound, not a real target.
  'chase-thief': [8, 18],
  // Max landing score is 100 (70 centerline + 30 flare). Capped at 80 so a
  // goal never demands a near-flawless landing.
  'emergency-landing': [40, 80],
}

function getToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function getMetricType(gameKey: string): GoalMetric {
  return COMPLETION_TIME_GAMES.has(gameKey) ? 'completion_time' : 'score'
}

function generateTarget(gameKey: string, seed: string): number {
  const hash = createHash('md5').update(`${seed}:${gameKey}`).digest('hex')
  const value = Number.parseInt(hash.slice(0, 8), 16)
  const [minimum, maximum] = TARGET_RANGES[gameKey] ?? [100, 300]
  return minimum + (value % (maximum - minimum + 1))
}

function mapDailyGoal(row: DailyGoalRow): DailyGoalView {
  const game = GAMES.find(({ key }) => key === row.games.game_key)

  return {
    goalId: row.id,
    gameKey: row.games.game_key,
    gameName: row.games.name,
    gameIcon: game?.icon ?? '🎮',
    metricType: row.metric_type,
    targetScore: row.target_score,
    completed: row.completed_at !== null,
    lowerIsBetter: row.games.lower_is_better,
  }
}

export async function getOrCreateDailyGoals(playerId: string): Promise<DailyGoalView[]> {
  const supabase = getSupabaseAdmin()
  const today = getToday()

  const { data: existing, error: existingError } = await supabase
    .from('daily_goals')
    .select(
      'id, metric_type, target_score, completed_at, games(game_key, name, lower_is_better)'
    )
    .eq('player_id', playerId)
    .eq('goal_date', today)

  if (existingError) throw new Error(`Database error: ${existingError.message}`)

  const rows = (existing ?? []) as unknown as DailyGoalRow[]
  if (rows.length >= 3) {
    return rows.map(mapDailyGoal)
  }

  const seed = createHash('md5').update(`${playerId}:${today}`).digest('hex')
  const existingGameKeys = new Set(rows.map((row) => row.games.game_key))
  const selectedGames = GAMES.filter(({ key }) => !existingGameKeys.has(key)).map(({ key }) => ({
    key,
    hash: createHash('md5').update(`${seed}:${key}`).digest('hex'),
  }))
    .sort((left, right) => left.hash.localeCompare(right.hash))
    .slice(0, 3 - rows.length)

  const { data: gameRows, error: gamesError } = await supabase
    .from('games')
    .select('id, game_key')
    .in(
      'game_key',
      selectedGames.map(({ key }) => key)
    )

  if (gamesError) throw new Error(`Database error: ${gamesError.message}`)

  const gameIdByKey = new Map(
    ((gameRows ?? []) as Array<{ id: string; game_key: string }>).map((row) => [
      row.game_key,
      row.id,
    ])
  )
  const inserts = selectedGames
    .filter(({ key }) => gameIdByKey.has(key))
    .map(({ key }) => ({
      player_id: playerId,
      goal_date: today,
      game_id: gameIdByKey.get(key),
      metric_type: getMetricType(key),
      target_score: generateTarget(key, seed),
    }))

  if (inserts.length > 0) {
    const { error: insertError } = await supabase
      .from('daily_goals')
      .upsert(inserts, { onConflict: 'player_id,goal_date,game_id' })

    if (insertError) throw new Error(`Database error: ${insertError.message}`)
  }

  const { data: created, error: createdError } = await supabase
    .from('daily_goals')
    .select(
      'id, metric_type, target_score, completed_at, games(game_key, name, lower_is_better)'
    )
    .eq('player_id', playerId)
    .eq('goal_date', today)

  if (createdError) throw new Error(`Database error: ${createdError.message}`)
  return ((created ?? []) as unknown as DailyGoalRow[]).map(mapDailyGoal)
}

export async function checkDailyGoals(
  playerId: string,
  gameKey: string,
  score: number,
  completionTime: number | null
): Promise<number> {
  const supabase = getSupabaseAdmin()
  const today = getToday()

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select('id, lower_is_better')
    .eq('game_key', gameKey)
    .maybeSingle()

  if (gameError) throw new Error(`Database error: ${gameError.message}`)
  if (!game) return 0

  const { id: gameId, lower_is_better: lowerIsBetter } = game as {
    id: string
    lower_is_better: boolean
  }
  const metricType = getMetricType(gameKey)

  let query = supabase
    .from('daily_goals')
    .update({ completed_at: new Date().toISOString() })
    .eq('player_id', playerId)
    .eq('goal_date', today)
    .eq('game_id', gameId)
    .eq('metric_type', metricType)
    .is('completed_at', null)

  if (metricType === 'score') {
    query = lowerIsBetter
      ? query.gte('target_score', score)
      : query.lte('target_score', score)
  } else if (completionTime !== null) {
    query = query.gte('target_score', completionTime)
  }

  const { data, error } = await query.select('id')
  if (error) throw new Error(`Database error: ${error.message}`)
  return data?.length ?? 0
}
