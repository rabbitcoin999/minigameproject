// Tone Drop types — interfaces for pure logic

export interface LaneConfig {
  index: number
  key: string
  solfege: string
  frequency: number
}

export interface DifficultyConfig {
  bpm: number
  beatIntervalMs: number
}

export interface ModeConfig {
  durationMs: number
}

export interface Note {
  lane: number
  targetTimeMs: number
}

export interface FallingNote {
  id: number
  lane: number
  targetTimeMs: number
  hit?: boolean
  missed?: boolean
  errorMs?: number
  score?: number
}

export interface GameConfig {
  bpm: number
  durationMs: number
}

export interface GameState {
  notes: FallingNote[]
  currentTimeMs: number
  score: number
  accuracy: number
  combo: number
  maxCombo: number
  missed: number
  phase: 'idle' | 'playing' | 'paused' | 'over'
}

export interface HitResult {
  hit: boolean
  score: number
  errorMs: number
}