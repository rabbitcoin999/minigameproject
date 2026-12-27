// Chase Thief game logic — pure functions, no React.
// You are the cop; catch the fleeing thief as many times as you can in 60 seconds.

export const GRID_COLS = 12
export const GRID_ROWS = 9
export const GAME_DURATION_MS = 60_000
// Player steps one cell per interval while a direction is held.
export const PLAYER_MOVE_INTERVAL_MS = 140
// Thief steps one cell per interval; speeds up as the score climbs.
export const THIEF_BASE_MOVE_MS = 520
export const THIEF_MIN_MOVE_MS = 260
export const THIEF_SPEEDUP_PER_CATCH = 10
export const SCORE_PER_CATCH = 1
// Thief respawns at least this many cells (Manhattan) away from the player.
export const RESPAWN_MIN_DISTANCE = 5
// Chance the thief actively flees (vs random-walking) on each step.
export const FLEE_CHANCE = 0.65

export type Direction = 'up' | 'down' | 'left' | 'right'
export type Phase = 'idle' | 'playing' | 'over'

export interface Position {
  x: number
  y: number
}

export interface ChaseState {
  phase: Phase
  player: Position
  thief: Position
  direction: Direction | null
  score: number
  elapsedMs: number
  playerMoveAccumMs: number
  thiefMoveAccumMs: number
  justCaught: boolean
}

// '#' = obstacle cell, '.' = open floor. Fixed layout: a small maze of blocks.
const OBSTACLE_LAYOUT = [
  '............',
  '.##......##.',
  '.##......##.',
  '............',
  '.....##.....',
  '.....##.....',
  '............',
  '.##......##.',
  '.##......##.',
]

export const OBSTACLES: Position[] = parseLayout(OBSTACLE_LAYOUT)

export const PLAYER_START: Position = { x: 0, y: 8 }
export const THIEF_START: Position = { x: 11, y: 0 }

function parseLayout(layout: string[]): Position[] {
  const obstacles: Position[] = []
  layout.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '#') obstacles.push({ x, y })
    }
  })
  return obstacles
}

const DELTAS: Record<Direction, Position> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

/** True when a cell is outside the arena or inside an obstacle. */
export function isBlocked(pos: Position): boolean {
  if (pos.x < 0 || pos.x >= GRID_COLS || pos.y < 0 || pos.y >= GRID_ROWS) return true
  return OBSTACLES.some((o) => o.x === pos.x && o.y === pos.y)
}

export function manhattan(a: Position, b: Position): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

/** Thief step interval for the current score — shrinks as the score climbs. */
export function thiefMoveMsFor(score: number): number {
  return Math.max(THIEF_MIN_MOVE_MS, THIEF_BASE_MOVE_MS - score * THIEF_SPEEDUP_PER_CATCH)
}

export function createInitialState(): ChaseState {
  return {
    phase: 'idle',
    player: { ...PLAYER_START },
    thief: { ...THIEF_START },
    direction: null,
    score: 0,
    elapsedMs: 0,
    playerMoveAccumMs: 0,
    thiefMoveAccumMs: 0,
    justCaught: false,
  }
}

export function startGame(): ChaseState {
  return { ...createInitialState(), phase: 'playing' }
}

/** Hold a direction (or release with null). Movement happens in tick(). */
export function setDirection(state: ChaseState, dir: Direction | null): ChaseState {
  if (state.phase !== 'playing' || state.direction === dir) return state
  // Reset the accumulator so a new direction responds immediately on the next tick.
  return { ...state, direction: dir, playerMoveAccumMs: 0 }
}

function neighborsOf(pos: Position): Position[] {
  return (Object.keys(DELTAS) as Direction[]).map((k) => ({
    x: pos.x + DELTAS[k].x,
    y: pos.y + DELTAS[k].y,
  }))
}

/** Move the player one cell in the held direction, if not blocked. */
export function stepPlayer(state: ChaseState): ChaseState {
  if (!state.direction) return state
  const d = DELTAS[state.direction]
  const next = { x: state.player.x + d.x, y: state.player.y + d.y }
  if (isBlocked(next)) return state
  return { ...state, player: next }
}

/**
 * Thief AI: flees (maximizes distance from the player) or random-walks.
 * A cornered thief (no free neighbor) stays put and waits to be caught.
 */
export function stepThief(state: ChaseState, rng: () => number = Math.random): ChaseState {
  const options = neighborsOf(state.thief).filter((p) => !isBlocked(p))
  if (options.length === 0) return state

  let target: Position
  if (rng() < FLEE_CHANCE) {
    let best = options[0]
    let bestDist = manhattan(best, state.player)
    for (const o of options) {
      const dist = manhattan(o, state.player)
      if (dist > bestDist) {
        best = o
        bestDist = dist
      }
    }
    target = best
  } else {
    target = options[Math.floor(rng() * options.length)]
  }
  return { ...state, thief: target }
}

function pickFreeCell(
  rng: () => number,
  minDistance: number,
  awayFrom: Position
): Position | null {
  const free: Position[] = []
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const cell = { x, y }
      if (!isBlocked(cell) && manhattan(cell, awayFrom) >= minDistance) free.push(cell)
    }
  }
  if (free.length === 0) return null
  return free[Math.floor(rng() * free.length)]
}

/** Respawn the thief at a random free cell away from the player. */
export function respawnThief(state: ChaseState, rng: () => number = Math.random): ChaseState {
  const cell =
    pickFreeCell(rng, RESPAWN_MIN_DISTANCE, state.player) ??
    pickFreeCell(rng, 0, state.player)
  if (!cell) return state
  return { ...state, thief: cell }
}

function catchThief(state: ChaseState, rng: () => number): ChaseState {
  return respawnThief({ ...state, score: state.score + SCORE_PER_CATCH }, rng)
}

/**
 * Advance the simulation by dtMs. Advances the timer, moves the player
 * (once per PLAYER_MOVE_INTERVAL_MS while a direction is held) and the thief
 * (once per thiefMoveMsFor(score)), and resolves catches either way.
 * Never mutates the input state. `rng` is injectable for deterministic tests.
 */
export function tick(
  state: ChaseState,
  dtMs: number,
  rng: () => number = Math.random
): ChaseState {
  if (state.phase !== 'playing') return state

  let s: ChaseState = {
    ...state,
    elapsedMs: Math.min(GAME_DURATION_MS, state.elapsedMs + dtMs),
  }
  let justCaught = false

  // Player movement
  if (s.direction) {
    s.playerMoveAccumMs += dtMs
    while (s.playerMoveAccumMs >= PLAYER_MOVE_INTERVAL_MS) {
      s.playerMoveAccumMs -= PLAYER_MOVE_INTERVAL_MS
      s = stepPlayer(s)
      if (s.player.x === s.thief.x && s.player.y === s.thief.y) {
        s = catchThief(s, rng)
        justCaught = true
        break // one catch per tick batch keeps pacing sane on lag spikes
      }
    }
  }

  // Thief movement
  const moveMs = thiefMoveMsFor(s.score)
  s.thiefMoveAccumMs += dtMs
  while (s.thiefMoveAccumMs >= moveMs) {
    s.thiefMoveAccumMs -= moveMs
    s = stepThief(s, rng)
    if (s.player.x === s.thief.x && s.player.y === s.thief.y) {
      s = catchThief(s, rng)
      justCaught = true
      break
    }
  }

  s.justCaught = justCaught
  if (s.elapsedMs >= GAME_DURATION_MS) {
    s.phase = 'over'
    s.direction = null
  }
  return s
}
