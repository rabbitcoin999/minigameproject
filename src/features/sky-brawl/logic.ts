// Sky Brawl game logic — pure functions, no React, no browser APIs.
// tick() never mutates its input and is deterministic for a given rng seed,
// so the whole simulation can be unit-tested under Node.

import type {
  Enemy,
  EnemyType,
  Facing,
  Fighter,
  GameState,
  PlayerInput,
  Projectile,
  ResumePhase,
  Vec2,
  WaveConfig,
} from './types.ts'
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COMBO_MAX_MULT,
  COMBO_STEP,
  COMBO_WINDOW_MS,
  CONTACT_FORGIVENESS,
  DIVER_COOLDOWN_MS,
  DIVER_HOVER_Y,
  DIVER_SPEED_MULT,
  DIVE_MAX_MS,
  DIVE_SPEED,
  ENEMY_BULLET_LIFE_MS,
  ENEMY_BULLET_RADIUS,
  ENEMY_BULLET_SPEED,
  ENEMY_DEFS,
  ENEMY_EASE,
  ENEMY_HIT_FLASH_MS,
  ENEMY_SPAWN_FADE_MS,
  MAX_ALIVE_ENEMIES,
  MAX_TICK_MS,
  PARTICLE_COUNT_DEATH,
  PARTICLE_COUNT_KILL,
  PARTICLE_LIFE_MS,
  PLAYER_ACCEL,
  PLAYER_DRAG,
  PLAYER_INVULN_MS,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_START_X,
  REFLECT_SPEED_MULT,
  SHOOTER_FAR,
  SHOOTER_NEAR,
  SHOT_COOLDOWN_MS,
  SHOT_DAMAGE,
  SHOT_LIFE_MS,
  SHOT_RADIUS,
  SHOT_SPEED,
  SLASH_ACTIVE_MS,
  SLASH_BACK_TOLERANCE,
  SLASH_COOLDOWN_MS,
  SLASH_DAMAGE,
  SLASH_KNOCKBACK,
  SLASH_LUNGE,
  SLASH_RANGE,
  SPAWN_INTERVAL_MS,
  WAVE_CLEAR_BONUS_PER_WAVE,
  WAVE_CLEAR_HEAL,
  WAVE_START_DELAY_MS,
  WAVE_TRANSITION_MS,
} from './constants.ts'

// ------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y)

function norm(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y)
  return len === 0 ? { x: 0, y: 0 } : { x: v.x / len, y: v.y / len }
}

const facingOf = (dx: number): Facing => (dx >= 0 ? 1 : -1)

// mulberry32 — advances s.rng in place and returns a float in [0, 1)
function rand(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const ENEMY_COLORS: Record<EnemyType, string> = {
  drone: '#ef4444',
  shooter: '#a855f7',
  diver: '#f97316',
}

// ------------------------------------------------------------
// State creation
// ------------------------------------------------------------

export function createFighter(): Fighter {
  return {
    pos: { x: PLAYER_START_X, y: ARENA_HEIGHT / 2 },
    vel: { x: 0, y: 0 },
    facing: 1,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    invulnMs: 0,
    shotCooldownMs: 0,
    slashCooldownMs: 0,
    slashActiveMs: 0,
    slashHitIds: [],
  }
}

export function createInitialState(seed = 1): GameState {
  return {
    phase: 'idle',
    pausedFrom: null,
    player: createFighter(),
    enemies: [],
    projectiles: [],
    particles: [],
    wave: 0,
    score: 0,
    kills: 0,
    combo: 0,
    bestCombo: 0,
    comboMs: 0,
    elapsedMs: 0,
    waveTransitionMs: 0,
    spawnQueue: [],
    spawnTimerMs: 0,
    nextId: 1,
    rng: seed | 0,
    events: [],
  }
}

/** Fresh game, already playing wave 1. */
export function startGame(seed = 1): GameState {
  const s = createInitialState(seed)
  beginWave(s, 1)
  return s
}

export function pauseGame(state: GameState): GameState {
  if (state.phase !== 'playing' && state.phase !== 'waveTransition') return state
  return { ...state, phase: 'paused', pausedFrom: state.phase as ResumePhase }
}

export function resumeGame(state: GameState): GameState {
  if (state.phase !== 'paused') return state
  return { ...state, phase: state.pausedFrom ?? 'playing', pausedFrom: null }
}

// ------------------------------------------------------------
// Waves
// ------------------------------------------------------------

export function getWaveConfig(wave: number): WaveConfig {
  const w = Math.max(1, Math.floor(wave))
  const drones = Math.min(3 + Math.floor(w / 2), 8)
  const shooters = w >= 2 ? Math.min(Math.floor(w / 2), 4) : 0
  const divers = w >= 4 ? Math.min(Math.floor((w - 2) / 2), 3) : 0
  return {
    drones,
    shooters,
    divers,
    total: drones + shooters + divers,
    speedScale: Math.min(1 + 0.04 * (w - 1), 1.8),
    fireIntervalMs: Math.max(1100, 2400 - 100 * (w - 1)),
  }
}

/** Interleaves enemy types so waves don't arrive as one block of the same enemy. */
export function buildSpawnQueue(wave: number): EnemyType[] {
  const cfg = getWaveConfig(wave)
  let drones = cfg.drones
  let shooters = cfg.shooters
  let divers = cfg.divers
  const queue: EnemyType[] = []
  while (drones + shooters + divers > 0) {
    if (drones > 0) {
      queue.push('drone')
      drones -= 1
    }
    if (shooters > 0) {
      queue.push('shooter')
      shooters -= 1
    }
    if (divers > 0) {
      queue.push('diver')
      divers -= 1
    }
  }
  return queue
}

function beginWave(s: GameState, wave: number): void {
  s.wave = wave
  s.phase = 'playing'
  s.pausedFrom = null
  s.spawnQueue = buildSpawnQueue(wave)
  s.spawnTimerMs = WAVE_START_DELAY_MS
}

// ------------------------------------------------------------
// Scoring helpers
// ------------------------------------------------------------

/** Kill-chain multiplier: x1 for the first kills, x2 from 5, x3 from 10. */
export function getComboMultiplier(combo: number): number {
  return Math.min(COMBO_MAX_MULT, 1 + Math.floor(Math.max(0, combo) / COMBO_STEP))
}

export function formatScore(score: number): string {
  return `${Math.round(score).toLocaleString('en-US')} pts`
}

export function formatWave(wave: number): string {
  return `Wave ${wave}`
}

export function formatHp(hp: number, maxHp: number): string {
  const full = clamp(Math.floor(hp), 0, maxHp)
  return '♥'.repeat(full) + '♡'.repeat(maxHp - full)
}

// ------------------------------------------------------------
// Spawning
// ------------------------------------------------------------

function addProjectile(
  s: GameState,
  owner: Projectile['owner'],
  pos: Vec2,
  vel: Vec2,
  damage: number,
  lifeMs: number,
  radius: number,
): void {
  s.projectiles.push({ id: s.nextId++, pos: { ...pos }, vel: { ...vel }, owner, damage, lifeMs, radius })
}

function burst(s: GameState, pos: Vec2, color: string, count: number): void {
  for (let i = 0; i < count; i++) {
    const angle = rand(s) * Math.PI * 2
    const speed = 60 + rand(s) * 180
    const life = PARTICLE_LIFE_MS * (0.6 + rand(s) * 0.6)
    s.particles.push({
      id: s.nextId++,
      pos: { ...pos },
      vel: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
      lifeMs: life,
      maxLifeMs: life,
      color,
      size: 2 + rand(s) * 3,
    })
  }
}

function spawnEnemy(s: GameState, type: EnemyType): void {
  const def = ENEMY_DEFS[type]
  const cfg = getWaveConfig(s.wave)
  const fromRight = s.player.pos.x < ARENA_WIDTH / 2
  const x = fromRight ? ARENA_WIDTH - 30 : 30
  const y = type === 'diver' ? DIVER_HOVER_Y : 40 + rand(s) * (ARENA_HEIGHT - 80)
  const bonusHp = Math.floor((s.wave - 1) / 5)
  const enemy: Enemy = {
    id: s.nextId++,
    type,
    pos: { x, y },
    vel: { x: 0, y: 0 },
    hp: def.hp + bonusHp,
    maxHp: def.hp + bonusHp,
    radius: def.radius,
    speed: def.speed * cfg.speedScale,
    facing: fromRight ? -1 : 1,
    spawnMs: ENEMY_SPAWN_FADE_MS,
    cooldownMs: type === 'shooter' ? 900 + rand(s) * 800 : type === 'diver' ? 800 + rand(s) * 600 : 0,
    mode: type === 'diver' ? 'hover' : 'normal',
    modeMs: 0,
    target: null,
    flashMs: 0,
  }
  s.enemies.push(enemy)
}

function updateSpawns(s: GameState, dt: number): void {
  if (s.spawnQueue.length === 0) return
  s.spawnTimerMs -= dt
  if (s.spawnTimerMs > 0) return
  if (s.enemies.length >= MAX_ALIVE_ENEMIES) {
    s.spawnTimerMs = 0 // wait for room, then spawn on the next free tick
    return
  }
  const type = s.spawnQueue.shift()
  if (type) spawnEnemy(s, type)
  s.spawnTimerMs = SPAWN_INTERVAL_MS
}

// ------------------------------------------------------------
// Player
// ------------------------------------------------------------

function updatePlayer(s: GameState, input: PlayerInput, dt: number): void {
  const p = s.player
  const dtS = dt / 1000

  let mx = clamp(input.moveX, -1, 1)
  let my = clamp(input.moveY, -1, 1)
  const len = Math.hypot(mx, my)
  if (len > 1) {
    mx /= len
    my /= len
  }

  // Thrust + exponential drag (frame-rate independent)
  p.vel.x += mx * PLAYER_ACCEL * dtS
  p.vel.y += my * PLAYER_ACCEL * dtS
  const drag = Math.exp(-PLAYER_DRAG * dtS)
  p.vel.x *= drag
  p.vel.y *= drag

  if (mx > 0.1) p.facing = 1
  else if (mx < -0.1) p.facing = -1

  p.pos.x += p.vel.x * dtS
  p.pos.y += p.vel.y * dtS

  if (p.pos.x < PLAYER_RADIUS) {
    p.pos.x = PLAYER_RADIUS
    p.vel.x = Math.max(0, p.vel.x)
  } else if (p.pos.x > ARENA_WIDTH - PLAYER_RADIUS) {
    p.pos.x = ARENA_WIDTH - PLAYER_RADIUS
    p.vel.x = Math.min(0, p.vel.x)
  }
  if (p.pos.y < PLAYER_RADIUS) {
    p.pos.y = PLAYER_RADIUS
    p.vel.y = Math.max(0, p.vel.y)
  } else if (p.pos.y > ARENA_HEIGHT - PLAYER_RADIUS) {
    p.pos.y = ARENA_HEIGHT - PLAYER_RADIUS
    p.vel.y = Math.min(0, p.vel.y)
  }

  p.invulnMs = Math.max(0, p.invulnMs - dt)
  p.shotCooldownMs = Math.max(0, p.shotCooldownMs - dt)
  p.slashCooldownMs = Math.max(0, p.slashCooldownMs - dt)
  p.slashActiveMs = Math.max(0, p.slashActiveMs - dt)

  if (input.shoot && p.shotCooldownMs <= 0) {
    p.shotCooldownMs = SHOT_COOLDOWN_MS
    addProjectile(
      s,
      'player',
      { x: p.pos.x + p.facing * (PLAYER_RADIUS + 6), y: p.pos.y },
      { x: p.facing * SHOT_SPEED, y: 0 },
      SHOT_DAMAGE,
      SHOT_LIFE_MS,
      SHOT_RADIUS,
    )
    s.events.push('shot')
  }

  if (input.slash && p.slashCooldownMs <= 0 && p.slashActiveMs <= 0) {
    p.slashCooldownMs = SLASH_COOLDOWN_MS
    p.slashActiveMs = SLASH_ACTIVE_MS
    p.slashHitIds = []
    p.vel.x += p.facing * SLASH_LUNGE
    s.events.push('slash')
  }
}

function hurtPlayer(s: GameState, from: Vec2): void {
  const p = s.player
  p.hp = Math.max(0, p.hp - 1)
  p.invulnMs = PLAYER_INVULN_MS
  s.combo = 0
  s.comboMs = 0
  let dir = norm({ x: p.pos.x - from.x, y: p.pos.y - from.y })
  if (dir.x === 0 && dir.y === 0) dir = { x: -p.facing, y: 0 }
  p.vel.x += dir.x * 320
  p.vel.y += dir.y * 320
  s.events.push('playerHit')
}

// ------------------------------------------------------------
// Enemies
// ------------------------------------------------------------

function easeVelocity(e: Enemy, desired: Vec2, dtS: number): void {
  const k = 1 - Math.exp(-ENEMY_EASE * dtS)
  e.vel.x += (desired.x - e.vel.x) * k
  e.vel.y += (desired.y - e.vel.y) * k
}

function fireEnemyBullet(s: GameState, e: Enemy): void {
  let dir = norm({ x: s.player.pos.x - e.pos.x, y: s.player.pos.y - e.pos.y })
  if (dir.x === 0 && dir.y === 0) dir = { x: e.facing, y: 0 }
  addProjectile(
    s,
    'enemy',
    { x: e.pos.x + dir.x * (e.radius + 4), y: e.pos.y + dir.y * (e.radius + 4) },
    { x: dir.x * ENEMY_BULLET_SPEED, y: dir.y * ENEMY_BULLET_SPEED },
    1,
    ENEMY_BULLET_LIFE_MS,
    ENEMY_BULLET_RADIUS,
  )
  s.events.push('enemyShot')
}

function updateEnemies(s: GameState, dt: number): void {
  const dtS = dt / 1000
  const player = s.player
  const cfg = getWaveConfig(s.wave)

  for (const e of s.enemies) {
    e.flashMs = Math.max(0, e.flashMs - dt)

    if (e.spawnMs > 0) {
      e.spawnMs = Math.max(0, e.spawnMs - dt)
      continue
    }

    e.cooldownMs = Math.max(0, e.cooldownMs - dt)
    const dx = player.pos.x - e.pos.x
    const dy = player.pos.y - e.pos.y

    if (e.type === 'drone') {
      const dir = norm({ x: dx, y: dy })
      easeVelocity(e, { x: dir.x * e.speed, y: dir.y * e.speed }, dtS)
    } else if (e.type === 'shooter') {
      const adx = Math.abs(dx)
      const sx = Math.sign(dx)
      const desiredX = adx > SHOOTER_FAR ? sx * e.speed : adx < SHOOTER_NEAR ? -sx * e.speed : 0
      const desiredY = clamp(dy * 2, -e.speed, e.speed)
      easeVelocity(e, { x: desiredX, y: desiredY }, dtS)
      if (e.cooldownMs <= 0) {
        fireEnemyBullet(s, e)
        e.cooldownMs = cfg.fireIntervalMs + rand(s) * 400
      }
    } else {
      updateDiver(e, player.pos, dtS, dt)
    }

    e.pos.x += e.vel.x * dtS
    e.pos.y += e.vel.y * dtS

    if (e.pos.x < e.radius) {
      e.pos.x = e.radius
      e.vel.x = Math.max(0, e.vel.x)
    } else if (e.pos.x > ARENA_WIDTH - e.radius) {
      e.pos.x = ARENA_WIDTH - e.radius
      e.vel.x = Math.min(0, e.vel.x)
    }
    if (e.pos.y < e.radius) {
      e.pos.y = e.radius
      e.vel.y = Math.max(0, e.vel.y)
    } else if (e.pos.y > ARENA_HEIGHT - e.radius) {
      e.pos.y = ARENA_HEIGHT - e.radius
      e.vel.y = Math.min(0, e.vel.y)
    }

    e.facing = e.mode === 'dive' ? facingOf(e.vel.x) : facingOf(dx)
  }
}

// Diver state machine: hover above the player -> dive at a locked target -> retreat -> hover
function updateDiver(e: Enemy, playerPos: Vec2, dtS: number, dtMs: number): void {
  const dx = playerPos.x - e.pos.x

  if (e.mode === 'dive') {
    e.modeMs -= dtMs
    const reached = e.target ? dist(e.pos, e.target) < 18 : true
    if (e.modeMs <= 0 || reached || e.pos.y >= ARENA_HEIGHT - e.radius - 2) {
      e.mode = 'retreat'
      e.cooldownMs = DIVER_COOLDOWN_MS
      e.target = null
    }
    return // velocity stays locked while diving
  }

  if (e.mode === 'retreat') {
    const desired = { x: clamp(dx, -e.speed, e.speed), y: -e.speed * 1.4 }
    easeVelocity(e, desired, dtS)
    if (e.pos.y <= DIVER_HOVER_Y + 20) e.mode = 'hover'
    return
  }

  // hover
  const maxX = e.speed * DIVER_SPEED_MULT
  const desired = {
    x: clamp(dx * 3, -maxX, maxX),
    y: clamp((DIVER_HOVER_Y - e.pos.y) * 3, -e.speed, e.speed),
  }
  easeVelocity(e, desired, dtS)

  if (Math.abs(dx) < 40 && e.cooldownMs <= 0) {
    e.mode = 'dive'
    e.modeMs = DIVE_MAX_MS
    e.target = { x: playerPos.x, y: playerPos.y }
    const dir = norm({ x: e.target.x - e.pos.x, y: e.target.y - e.pos.y })
    e.vel = { x: dir.x * DIVE_SPEED, y: dir.y * DIVE_SPEED }
  }
}

function damageEnemy(s: GameState, e: Enemy, damage: number): void {
  e.hp -= damage
  e.flashMs = ENEMY_HIT_FLASH_MS
  s.events.push('enemyHit')
}

// ------------------------------------------------------------
// Projectiles, slash, combat
// ------------------------------------------------------------

function updateProjectiles(s: GameState, dt: number): void {
  const dtS = dt / 1000
  const margin = 24
  s.projectiles = s.projectiles.filter((p) => {
    p.pos.x += p.vel.x * dtS
    p.pos.y += p.vel.y * dtS
    p.lifeMs -= dt
    return (
      p.lifeMs > 0 &&
      p.pos.x > -margin &&
      p.pos.x < ARENA_WIDTH + margin &&
      p.pos.y > -margin &&
      p.pos.y < ARENA_HEIGHT + margin
    )
  })
}

function inSlashZone(p: Fighter, pos: Vec2, radius: number): boolean {
  const dx = pos.x - p.pos.x
  const dy = pos.y - p.pos.y
  return Math.hypot(dx, dy) <= SLASH_RANGE + radius && dx * p.facing >= -SLASH_BACK_TOLERANCE
}

// While the slash is live: damage + knock back enemies in front, reflect enemy bullets.
function resolveSlash(s: GameState): void {
  const p = s.player
  if (p.slashActiveMs <= 0) return

  for (const e of s.enemies) {
    if (e.spawnMs > 0 || e.hp <= 0 || p.slashHitIds.includes(e.id)) continue
    if (!inSlashZone(p, e.pos, e.radius)) continue
    p.slashHitIds.push(e.id)
    damageEnemy(s, e, SLASH_DAMAGE)
    let dir = norm({ x: e.pos.x - p.pos.x, y: e.pos.y - p.pos.y })
    if (dir.x === 0 && dir.y === 0) dir = { x: p.facing, y: 0 }
    e.vel = { x: dir.x * SLASH_KNOCKBACK, y: dir.y * SLASH_KNOCKBACK }
    if (e.mode === 'dive') {
      e.mode = 'retreat'
      e.cooldownMs = DIVER_COOLDOWN_MS
      e.target = null
    }
  }

  for (const proj of s.projectiles) {
    if (proj.owner !== 'enemy' || !inSlashZone(p, proj.pos, proj.radius)) continue
    proj.owner = 'player'
    proj.vel = { x: -proj.vel.x * REFLECT_SPEED_MULT, y: -proj.vel.y * REFLECT_SPEED_MULT }
    proj.damage = SHOT_DAMAGE + 1 // a parried bullet hits harder than a normal shot
    proj.lifeMs = SHOT_LIFE_MS
    s.events.push('reflect')
  }
}

function resolveCombat(s: GameState): void {
  const p = s.player
  const remaining: Projectile[] = []

  for (const proj of s.projectiles) {
    let consumed = false
    if (proj.owner === 'player') {
      for (const e of s.enemies) {
        if (e.spawnMs > 0 || e.hp <= 0) continue
        if (dist(proj.pos, e.pos) <= proj.radius + e.radius) {
          damageEnemy(s, e, proj.damage)
          const d = norm(proj.vel)
          e.vel.x += d.x * 60
          e.vel.y += d.y * 60
          consumed = true
          break
        }
      }
    } else if (p.invulnMs <= 0 && p.hp > 0) {
      if (dist(proj.pos, p.pos) <= proj.radius + PLAYER_RADIUS - CONTACT_FORGIVENESS) {
        hurtPlayer(s, proj.pos)
        consumed = true
      }
    }
    if (!consumed) remaining.push(proj)
  }
  s.projectiles = remaining

  if (p.invulnMs <= 0 && p.hp > 0) {
    for (const e of s.enemies) {
      if (e.spawnMs > 0 || e.hp <= 0) continue
      if (dist(e.pos, p.pos) <= e.radius + PLAYER_RADIUS - CONTACT_FORGIVENESS) {
        hurtPlayer(s, e.pos)
        const away = norm({ x: e.pos.x - p.pos.x, y: e.pos.y - p.pos.y })
        e.vel = { x: away.x * 250, y: away.y * 250 }
        if (e.mode === 'dive') {
          e.mode = 'retreat'
          e.cooldownMs = DIVER_COOLDOWN_MS
          e.target = null
        }
        break
      }
    }
  }
}

function sweepDeadEnemies(s: GameState): void {
  const alive: Enemy[] = []
  for (const e of s.enemies) {
    if (e.hp > 0) {
      alive.push(e)
      continue
    }
    s.kills += 1
    s.combo += 1
    s.bestCombo = Math.max(s.bestCombo, s.combo)
    s.comboMs = COMBO_WINDOW_MS
    s.score += ENEMY_DEFS[e.type].score * getComboMultiplier(s.combo)
    burst(s, e.pos, ENEMY_COLORS[e.type], PARTICLE_COUNT_KILL)
    s.events.push('enemyKilled')
  }
  s.enemies = alive
}

function updateCombo(s: GameState, dt: number): void {
  if (s.combo <= 0) return
  s.comboMs -= dt
  if (s.comboMs <= 0) {
    s.combo = 0
    s.comboMs = 0
  }
}

function updateParticles(s: GameState, dt: number): void {
  const dtS = dt / 1000
  const drag = Math.exp(-3 * dtS)
  s.particles = s.particles.filter((pt) => {
    pt.pos.x += pt.vel.x * dtS
    pt.pos.y += pt.vel.y * dtS
    pt.vel.x *= drag
    pt.vel.y *= drag
    pt.lifeMs -= dt
    return pt.lifeMs > 0
  })
}

function updateWave(s: GameState, dt: number): void {
  if (s.phase === 'playing') {
    if (s.spawnQueue.length === 0 && s.enemies.length === 0 && s.player.hp > 0) {
      s.score += WAVE_CLEAR_BONUS_PER_WAVE * s.wave
      s.player.hp = Math.min(s.player.maxHp, s.player.hp + WAVE_CLEAR_HEAL)
      s.projectiles = s.projectiles.filter((p) => p.owner === 'player')
      s.phase = 'waveTransition'
      s.waveTransitionMs = WAVE_TRANSITION_MS
      s.events.push('waveClear')
    }
  } else if (s.phase === 'waveTransition') {
    s.waveTransitionMs -= dt
    if (s.waveTransitionMs <= 0) beginWave(s, s.wave + 1)
  }
}

function checkGameOver(s: GameState): void {
  if (s.player.hp > 0 || s.phase === 'gameOver') return
  s.phase = 'gameOver'
  s.pausedFrom = null
  burst(s, s.player.pos, '#22d3ee', PARTICLE_COUNT_DEATH)
  s.events.push('gameOver')
}

// ------------------------------------------------------------
// Main step
// ------------------------------------------------------------

/**
 * Advances the simulation by dtMs. Returns a new state (the input is untouched).
 * Does nothing unless the phase is 'playing' or 'waveTransition'.
 */
export function tick(state: GameState, input: PlayerInput, dtMs: number): GameState {
  if (state.phase !== 'playing' && state.phase !== 'waveTransition') return state

  const dt = clamp(dtMs, 0, MAX_TICK_MS)
  const s = structuredClone(state)
  s.events = []
  s.elapsedMs += dt

  updatePlayer(s, input, dt)
  if (s.phase === 'playing') updateSpawns(s, dt)
  updateEnemies(s, dt)
  updateProjectiles(s, dt)
  resolveSlash(s)
  resolveCombat(s)
  sweepDeadEnemies(s)
  updateCombo(s, dt)
  updateParticles(s, dt)
  updateWave(s, dt)
  checkGameOver(s)

  return s
}

export function createInput(partial: Partial<PlayerInput> = {}): PlayerInput {
  return { moveX: 0, moveY: 0, shoot: false, slash: false, ...partial }
}
