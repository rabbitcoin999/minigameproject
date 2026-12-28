import type { GameKey, Difficulty } from '@/types/game'
import { TOTAL_ROUNDS, MIN_DELAY_MS } from '../../features/reaction/logic.ts'

// Tone Drop constants for validation
const TONE_DROP_MAX_SCORE = 100
// Standard mode: 60s/100pts = 600ms/pt. Quick mode: 30s/100pts = 300ms/pt.
// Use standard mode's 600 as the baseline; validation applies 3x tolerance (1800ms/pt).
// This catches cheat submissions like 100pts in 10s (100ms/pt).
const TONE_DROP_MIN_DURATION_PER_POINT = 600

// ------------------------------------------------------------
// Server-side score validation rules per game (anti-cheat layer)
// These are sanity bounds: a submitted score must be plausible.
// ------------------------------------------------------------

export interface ScoreRule {
  maxScore: number
  // Games with a duration: minimum time in ms needed to achieve maxScore
  minDurationPerPoint?: number
  requiresCompletionTime?: boolean
  requiresDifficulty?: boolean
  minCompletionTime?: number
  maxCompletionTime?: number
  description: string
}

export const RACING_MIN_LAP_MS = 50_000

export const SCORE_RULES: Record<GameKey, ScoreRule> = {
  snake: {
    maxScore: 10_000,
    // Each food = 10 pts; eating needs >= ~600ms per food realistically at high speed... be generous
    minDurationPerPoint: 100,
    description: 'Snake score from food collected (10 per food).',
  },
  '2048': {
    maxScore: 2_000_000,
    minDurationPerPoint: 0.5,
    description: '2048 score from tile merges.',
  },
  memory: {
    // `score` holds the move count; ranking uses completion_time primarily.
    maxScore: 500,
    requiresCompletionTime: true,
    requiresDifficulty: true,
    minCompletionTime: 2_000, // Can't possibly finish in under 2s
    maxCompletionTime: 3_600_000, // 1 hour cap
    description: 'Memory: completion_time (ms) is the primary rank; score holds move count.',
  },
  reaction: {
    maxScore: 5_000, // average reaction ms; lower is better
    requiresCompletionTime: false,
    minCompletionTime: 100, // human minimum avg reaction
    maxCompletionTime: 2_000,
    description: 'Reaction: score is average reaction time (ms); lower is better.',
  },
  'whack-a-mole': {
    maxScore: 300, // 30s game; with bonuses ~ a few moles per second max
    minDurationPerPoint: 80,
    description: 'Whack-a-Mole score from moles hit in 30 seconds.',
  },
  runner: {
    maxScore: 25_000,
    minDurationPerPoint: 40,
    description: 'Runner: score is distance survived in meters; ~33 ms per meter at max speed.',
  },
  racing: {
    // score = best single-lap time in ms (lower is better). The circuit is ~2.9 km;
    // the fastest physically possible lap is well above 55 s, and 15 min is a generous cap.
    maxScore: 900_000,
    description: 'Racing: score is the best lap time in milliseconds; lower is better.',
  },
  'brick-blast': {
    maxScore: 500_000, // Theoretical max across many levels
    minDurationPerPoint: 50,
    description: 'Brick Blast: score from destroying bricks across multiple levels.',
  },
  'tank-fight': {
    maxScore: 200_000, // Max waves * (enemies per wave * 100 + wave bonus)
    minDurationPerPoint: 15, // 100 pts per kill, multiple kills/sec possible
    description: 'Tank Fight: score from destroying enemy tanks and wave bonuses.',
  },
  'tone-drop': {
    maxScore: TONE_DROP_MAX_SCORE,
    requiresDifficulty: true,
    minDurationPerPoint: TONE_DROP_MIN_DURATION_PER_POINT,
    description: 'Tone Drop: normalized average score (0-100) across all notes; missed notes count as 0.',
  },
  'heist-rush': {
    // `completion_time` (ms) is the primary rank; `score` holds total penalty ms (tie-breaker).
    maxScore: 300_000,
    requiresCompletionTime: true,
    minCompletionTime: 30_000, // the 5 stages can't physically be beaten in under 30s
    maxCompletionTime: 600_000, // 10 minutes
    // No minDurationPerPoint: `score` holds penalty MS, not points, so a points-per-ms rule would
    // reject every legitimate run (8s of penalties in a 90s run already trips the 3x tolerance).
    // The real anti-cheat lever here is the completion-time window below.
    description: 'Heist Rush: completion_time (ms) is primary rank; score = total penalty ms.',
  },
  'sky-brawl': {
    maxScore: 200_000, // endless waves; a very long, very clean run
    // Kills are worth 100-200 pts x up to 3 (combo). Spawn pacing caps the kill rate at a few per
    // second, so ~200 pts/s is a generous ceiling (validation adds another 3x tolerance on top).
    minDurationPerPoint: 5,
    description: 'Sky Brawl: score from downing enemy flyers (combo up to x3) plus wave-clear bonuses.',
  },
  'chase-thief': {
    maxScore: 200, // 60s game; the player moves a cell every 140ms, so a catch every ~0.5-1s is realistic
    minDurationPerPoint: 250,
    description: 'Chase Thief: score from catching the thief in 60 seconds.',
  },
  'emergency-landing': {
    maxScore: 100, // 70 centerline accuracy + 30 flare bonus; crash = 0
    // One landing per run. The approach from 100 m at ~5.5 m/s descent takes ~18 s minimum,
    // so 100 points in under ~18 s is impossible (180 ms/point; validation adds 3x tolerance).
    minDurationPerPoint: 180,
    description: 'Emergency Landing: one landing — centerline accuracy (max 70) plus flare bonus (max 30).',
  },
  'stunt-plane': {
    maxScore: 100_000, // High combo runs with all gates + stunts could reach ~50k realistically
    // 90s game with ~25 gates and stunts. A clean run with max combos might hit ~20k,
    // so ~4-5 ms/point is a generous floor (validation adds 3x tolerance).
    minDurationPerPoint: 4,
    description: 'Stunt Plane: gate passes plus barrel roll/loop/dive combo bonuses in a timed 90s course.',
  },
}

export interface ScoreValidationInput {
  gameKey: GameKey
  score: number
  completionTime: number | null
  difficulty: Difficulty | null
  playDurationMs: number | null
}

export interface ScoreValidationResult {
  valid: boolean
  reason?: string
}

export function validateScoreRules(input: ScoreValidationInput): ScoreValidationResult {
  const rule = SCORE_RULES[input.gameKey]
  if (!rule) {
    return { valid: false, reason: 'Unknown game' }
  }

  // Difficulty checks
  if (rule.requiresDifficulty && !input.difficulty) {
    return { valid: false, reason: 'This game requires a difficulty level.' }
  }
  if (input.difficulty && !rule.requiresDifficulty) {
    return { valid: false, reason: 'This game does not accept a difficulty level.' }
  }

  // Completion time checks
  if (rule.requiresCompletionTime && (input.completionTime === null || input.completionTime <= 0)) {
    return { valid: false, reason: 'This game requires a valid completion time.' }
  }

  if (input.completionTime !== null && rule.minCompletionTime !== undefined) {
    if (input.completionTime < rule.minCompletionTime) {
      return { valid: false, reason: 'Completion time is impossibly fast.' }
    }
  }

  if (input.completionTime !== null && rule.maxCompletionTime !== undefined) {
    if (input.completionTime > rule.maxCompletionTime) {
      return { valid: false, reason: 'Completion time is too long.' }
    }
  }

  // Reaction game: score IS the average reaction time; check bounds
  if (input.gameKey === 'reaction') {
    if (input.score < rule.minCompletionTime! || input.score > rule.maxCompletionTime!) {
      return { valid: false, reason: 'Reaction time out of plausible range.' }
    }
  }

  // Racing: score IS the best lap time (ms). The ideal racing line is ~75 s, so anything
  // under 50 s is impossible, and the race (durationMs) must have lasted at least one lap.
  if (input.gameKey === 'racing') {
    if (input.score < RACING_MIN_LAP_MS) {
      return { valid: false, reason: 'Lap time is impossibly fast.' }
    }
    if (input.playDurationMs !== null && input.playDurationMs < input.score) {
      return { valid: false, reason: 'Race duration is shorter than the lap time.' }
    }
  }

  // Tone Drop runs are a fixed length, which also selects the leaderboard mode.
  if (
    input.gameKey === 'tone-drop' &&
    input.playDurationMs !== null &&
    input.playDurationMs !== 30_000 &&
    input.playDurationMs !== 60_000
  ) {
    return { valid: false, reason: 'Invalid play duration.' }
  }

  // Heist Rush time includes penalties; the duration can never exceed it.
  if (
    input.gameKey === 'heist-rush' &&
    input.completionTime !== null &&
    input.playDurationMs !== null &&
    input.playDurationMs > input.completionTime
  ) {
    return { valid: false, reason: 'Invalid play duration.' }
  }

  // Score upper bound (memory: move count cap, not 0)
  const maxScore = input.gameKey === 'reaction' ? rule.maxCompletionTime! : rule.maxScore
  if (input.score > maxScore) {
    return { valid: false, reason: 'Score exceeds the maximum possible for this game.' }
  }

  // Memory: too few moves for the pair count means the submission is bogus
  if (input.gameKey === 'memory' && input.difficulty) {
    const requiredMoves = { easy: 4, medium: 8, hard: 12 }[input.difficulty]
    if (input.score < requiredMoves) {
      return { valid: false, reason: 'Move count is lower than the number of pairs.' }
    }
  }

  // Play duration sanity: score-per-time plausibility
  if (
    input.playDurationMs !== null &&
    input.playDurationMs > 0 &&
    rule.minDurationPerPoint !== undefined &&
    rule.minDurationPerPoint > 0
  ) {
    const pointsPerMs = input.score / input.playDurationMs
    const maxPointsPerMs = 1 / rule.minDurationPerPoint
    if (pointsPerMs > maxPointsPerMs * 3) {
      // 3x tolerance for scoring variance
      return { valid: false, reason: 'Score is implausibly high for the play duration.' }
    }
  }

  // For timed games (memory, reaction): play duration should roughly match completion time
  if (
    input.playDurationMs !== null &&
    input.completionTime !== null &&
    input.gameKey !== '2048'
  ) {
    // Completion time should be within [50%, 200%] of play duration... generous
    if (input.completionTime > input.playDurationMs * 2) {
      return { valid: false, reason: 'Completion time exceeds session duration.' }
    }
  }

  return { valid: true }
}

// Allowance for the delay between a run starting in the browser and its
// session row being created.
export const SESSION_GRACE_MS = 10_000

// Games whose run always lasts a fixed time.
const FIXED_RUN_MS: Partial<Record<GameKey, number>> = {
  'whack-a-mole': 30_000,
  'chase-thief': 60_000,
}

/**
 * The least real time (server clock) that must separate session creation from
 * score submission for the claimed result to be possible.
 */
export function computeMinElapsedMs(input: {
  gameKey: GameKey
  score: number
  completionTime: number | null
  playDurationMs: number
}): number {
  const { gameKey, score, completionTime, playDurationMs } = input
  const claims = [FIXED_RUN_MS[gameKey] ?? 0]

  if (gameKey === 'heist-rush') {
    // completionTime = real time + penalties (score) - bonuses
    claims.push((completionTime ?? 0) - score)
  } else {
    claims.push(playDurationMs, completionTime ?? 0)
  }

  if (gameKey === 'reaction') {
    claims.push(TOTAL_ROUNDS * (MIN_DELAY_MS + score))
  }

  const perPoint = SCORE_RULES[gameKey].minDurationPerPoint
  if (perPoint !== undefined) {
    claims.push((score * perPoint) / 3) // same 3x tolerance as validateScoreRules
  }

  return Math.max(0, Math.ceil(Math.max(...claims) - SESSION_GRACE_MS))
}
