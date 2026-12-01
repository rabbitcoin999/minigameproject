// Heist Rush types — pure TypeScript, no React dependencies

export type StageKey =
  | 'math-lock'
  | 'wire-connect'
  | 'memory-code'
  | 'gold-rush'
  | 'getaway'

export type GamePhase = 'idle' | 'playing' | 'transition' | 'complete'

export interface StageConfig {
  key: StageKey
  label: string
  icon: string
  storyText: string
  estimatedTimeMs: number // rough estimate for progress bar
}

export interface StageResult {
  stageKey: StageKey
  elapsedMs: number
  penaltiesMs: number
  success: boolean
}

export interface GameState {
  currentStageIndex: number
  phase: GamePhase
  stageResults: StageResult[]
  totalElapsedMs: number
  totalPenaltiesMs: number
  isTransitioning: boolean
  transitionText: string
}

export interface MathLockProblem {
  a: number
  b: number
  operator: '+' | '-'
  answer: number
}

export interface WireConnectWire {
  id: number
  color: string
  leftPos: { x: number; y: number }
  rightPos: { x: number; y: number }
  connected: boolean
  matchedWith?: number
}

export interface MemoryCodeSequence {
  sequence: number[]
  currentIndex: number
  playerInput: number[]
  round: number
  showing: boolean
}

export interface GoldRushBar {
  id: number
  x: number
  y: number
  collected: boolean
  spawnTime: number
}

export interface GetawayState {
  playerX: number
  playerY: number
  obstacles: GetawayObstacle[]
  speed: number
  stunnedUntil: number
}

export interface GetawayObstacle {
  id: number
  lane: number
  y: number
  width: number
  height: number
  passed: boolean
}

