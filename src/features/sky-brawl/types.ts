// Sky Brawl types — plain TypeScript interfaces, no logic

export interface Vec2 {
  x: number
  y: number
}

export type GamePhase = 'idle' | 'playing' | 'paused' | 'waveTransition' | 'gameOver'
export type ResumePhase = 'playing' | 'waveTransition'

export type EnemyType = 'drone' | 'shooter' | 'diver'
export type EnemyMode = 'normal' | 'hover' | 'dive' | 'retreat'
export type Facing = 1 | -1

export interface Fighter {
  pos: Vec2
  vel: Vec2
  facing: Facing
  hp: number
  maxHp: number
  invulnMs: number
  shotCooldownMs: number
  slashCooldownMs: number
  slashActiveMs: number // > 0 while the slash hitbox is live
  slashHitIds: number[] // enemies already hit by the current swing
}

export interface Enemy {
  id: number
  type: EnemyType
  pos: Vec2
  vel: Vec2
  hp: number
  maxHp: number
  radius: number
  speed: number
  facing: Facing
  spawnMs: number // > 0 while fading in (harmless, can't be hit)
  cooldownMs: number // shooter: next shot, diver: next dive
  mode: EnemyMode
  modeMs: number
  target: Vec2 | null // diver: locked dive target
  flashMs: number // hit flash (visual only)
}

export interface Projectile {
  id: number
  pos: Vec2
  vel: Vec2
  owner: 'player' | 'enemy'
  damage: number
  lifeMs: number
  radius: number
}

export interface Particle {
  id: number
  pos: Vec2
  vel: Vec2
  lifeMs: number
  maxLifeMs: number
  color: string
  size: number
}

// One-tick notifications for the UI (sounds). Cleared at the start of every tick.
export type GameEvent =
  | 'shot'
  | 'slash'
  | 'enemyShot'
  | 'enemyHit'
  | 'enemyKilled'
  | 'playerHit'
  | 'reflect'
  | 'waveClear'
  | 'gameOver'

export interface GameState {
  phase: GamePhase
  pausedFrom: ResumePhase | null
  player: Fighter
  enemies: Enemy[]
  projectiles: Projectile[]
  particles: Particle[]
  wave: number
  score: number
  kills: number
  combo: number
  bestCombo: number
  comboMs: number
  elapsedMs: number // simulated play time (pauses excluded)
  waveTransitionMs: number
  spawnQueue: EnemyType[]
  spawnTimerMs: number
  nextId: number
  rng: number // mulberry32 state — keeps the simulation deterministic and testable
  events: GameEvent[]
}

export interface PlayerInput {
  moveX: number // -1..1
  moveY: number // -1..1
  shoot: boolean
  slash: boolean
}

export interface WaveConfig {
  drones: number
  shooters: number
  divers: number
  total: number
  speedScale: number
  fireIntervalMs: number
}
