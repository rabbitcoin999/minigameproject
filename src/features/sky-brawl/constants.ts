// Sky Brawl constants — pure values, no logic

// Arena (side view, 800x500 logical pixels)
export const ARENA_WIDTH = 800
export const ARENA_HEIGHT = 500

// Simulation
export const MAX_TICK_MS = 50 // dt is clamped so a lag spike can't teleport things

// Player flight
export const PLAYER_RADIUS = 16
export const PLAYER_ACCEL = 1040 // px/s^2
export const PLAYER_DRAG = 4 // 1/s  -> terminal speed = ACCEL / DRAG = 260 px/s
export const PLAYER_MAX_HP = 5
export const PLAYER_INVULN_MS = 1000
export const PLAYER_START_X = 140

// Ranged attack
export const SHOT_COOLDOWN_MS = 260
export const SHOT_SPEED = 640
export const SHOT_LIFE_MS = 900
export const SHOT_DAMAGE = 1
export const SHOT_RADIUS = 5

// Melee slash (also lunges forward and reflects enemy bullets)
export const SLASH_COOLDOWN_MS = 450
export const SLASH_ACTIVE_MS = 160
export const SLASH_RANGE = 72
export const SLASH_BACK_TOLERANCE = 8 // px behind the player that still counts as "in front"
export const SLASH_DAMAGE = 2
export const SLASH_LUNGE = 380 // px/s impulse along facing
export const SLASH_KNOCKBACK = 420
export const REFLECT_SPEED_MULT = 1.25

// Enemies
export const ENEMY_EASE = 5 // 1/s velocity easing toward the desired velocity
export const ENEMY_SPAWN_FADE_MS = 450 // enemy is harmless while it fades in
export const ENEMY_BULLET_SPEED = 250
export const ENEMY_BULLET_LIFE_MS = 3000
export const ENEMY_BULLET_RADIUS = 5
export const ENEMY_HIT_FLASH_MS = 120
export const CONTACT_FORGIVENESS = 4 // px shaved off contact radii so grazes don't hurt

export const SHOOTER_FAR = 300
export const SHOOTER_NEAR = 200

export const DIVER_HOVER_Y = 60
export const DIVER_SPEED_MULT = 1.3
export const DIVE_SPEED = 380
export const DIVE_MAX_MS = 900
export const DIVER_COOLDOWN_MS = 2000

// Per-type stats. `speed` is the base px/s before the wave speed scale.
export const ENEMY_DEFS = {
  drone: { hp: 2, radius: 14, speed: 90, score: 100 },
  shooter: { hp: 2, radius: 15, speed: 70, score: 150 },
  diver: { hp: 3, radius: 16, speed: 110, score: 200 },
} as const

// Waves
export const WAVE_START_DELAY_MS = 800
export const SPAWN_INTERVAL_MS = 700
export const MAX_ALIVE_ENEMIES = 8
export const WAVE_TRANSITION_MS = 2200
export const WAVE_CLEAR_BONUS_PER_WAVE = 100
export const WAVE_CLEAR_HEAL = 1

// Combo
export const COMBO_WINDOW_MS = 2500
export const COMBO_STEP = 5 // kills per extra multiplier step
export const COMBO_MAX_MULT = 3

// Particles
export const PARTICLE_COUNT_KILL = 10
export const PARTICLE_COUNT_DEATH = 28
export const PARTICLE_LIFE_MS = 450
