// Emergency Landing game logic — pure functions, no React, no DOM.
// One run = one landing attempt on final approach.
//   • ←/→ steer laterally to hold the runway centerline.
//   • ↑/↓ pitch to control descent rate (pull up to flare before touchdown).
// Score (0-100): centerline accuracy (max 70) + touchdown smoothness (max 30).
// A crash (landed short / off the side / too hard / overshot / out of fuel) scores 0.
// After touchdown the plane taxis down the runway and stops; a crash plays a
// short tumble animation. The UI only renders what this state machine computes.

// ---------- World constants ----------
/** Distance from the start point to the runway threshold (m). */
export const RUNWAY_START_M = 900
/** Paved runway length beyond the threshold (m). */
export const RUNWAY_LENGTH_M = 600
/** Half width of the runway (m). Centerline is x = 0. */
export const RUNWAY_HALF_WIDTH_M = 15
/** z of the far runway end. */
export const RUNWAY_END_M = RUNWAY_START_M + RUNWAY_LENGTH_M

// ---------- Plane constants ----------
export const START_ALTITUDE_M = 100
export const START_X_M = 0
/** Constant-ish forward speed along +z (m/s). */
export const FORWARD_SPEED_MPS = 55
/** Descent rate with a neutral pitch (m/s, negative = descending). */
export const BASE_DESCENT_MPS = -5.5
/** How much the pitch input can add/subtract from the descent rate (m/s). */
export const PITCH_AUTHORITY_MPS = 3.5
/** Lateral steering speed (m/s) at full roll input. */
export const LATERAL_SPEED_MPS = 14
/** Hard cap on how long the approach may take (fuel). */
export const MAX_FLIGHT_MS = 90_000
/** Elapsed approach time at which the left engine catches fire (ms). */
export const ENGINE_FIRE_AT_MS = 10_000
/** Descent multiplier once both engines are gone (overrun death dive). */
export const FAILING_VSPEED_MULT = 2.6

// ---------- Wind ----------
export const WIND_MAX_MPS = 6
/** Average time between gust direction changes (ms). */
export const WIND_GUST_INTERVAL_MS = 2500
/** Fraction of the remaining wind error closed per second. */
export const WIND_EASE_PER_S = 0.9

// ---------- Landing judgment ----------
export const CENTERLINE_MAX = 70
export const FLARE_MAX = 30
/** Touchdown vertical speed that earns the full flare bonus (m/s). */
export const SOFT_LANDING_MPS = -2
/** Touchdown vertical speed at/below which the gear collapses (m/s). */
export const HARD_LANDING_MPS = -7.5

// ---------- Post-touchdown animations ----------
export const TAXI_DECEL_MPSS = 5
export const TAXI_STOP_SPEED_MPS = 1
export const CRASH_DECEL_MPSS = 14
export const CRASH_ANIM_MS = 1800
export const MAX_LATERAL_ABS_M = 80

export type Phase = 'idle' | 'flying' | 'taxiing' | 'crashing' | 'over'
export type Axis = 'left' | 'right' | 'up' | 'down'

export type CrashKind =
  | 'short' // touched down before the runway threshold
  | 'side' // touched down off the runway's side
  | 'hard' // slammed down — gear collapsed
  | 'overshoot' // flew past the runway end while still airborne
  | 'fuel' // ran out of fuel mid-air

export interface LandingState {
  phase: Phase
  elapsedMs: number
  /** Lateral offset from the runway centerline (m). */
  x: number
  /** Altitude (m). */
  y: number
  /** Forward distance traveled (m); the runway starts at RUNWAY_START_M. */
  z: number
  /** Forward speed (m/s). */
  speed: number
  /** Vertical speed (m/s, negative = descending). */
  vspeed: number
  /** Eased pitch input, -1 (nose down) .. +1 (nose up). Used for visuals too. */
  pitch: number
  /** Eased roll input, -1 (bank left) .. +1 (bank right). Visual. */
  roll: number
  /** Held inputs. */
  input: { left: boolean; right: boolean; up: boolean; down: boolean }
  /** Current lateral wind (m/s; positive pushes right). */
  windX: number
  /** Wind target the gust system eases toward. */
  windTarget: number
  windTimerMs: number
  /** ms spent in the current post-touchdown phase (taxi/crash). */
  animMs: number
  /** |x| at the moment of touchdown (null until touchdown). */
  touchdownOffset: number | null
  /** Vertical speed at touchdown (null until touchdown). */
  touchdownRate: number | null
  /** Final score 0-100. */
  score: number
  outcome: 'none' | 'landed' | 'crashed'
  crashKind: CrashKind | null
  /** Which engines are burning: null = none, 'left' = mid-approach fire, 'both' = death dive. */
  engineFire: 'left' | 'both' | null
  /** True once the plane has overflown the runway and is going down. */
  failing: boolean
}

// ---------- Input easing ----------
const PITCH_EASE_PER_S = 4
const ROLL_EASE_PER_S = 6

export function createInitialState(rng: () => number = Math.random): LandingState {
  // Slight randomization so every approach differs: a small starting offset
  // and a first gust that may already be pushing the plane around.
  const startOffset = (rng() - 0.5) * 12
  const firstWind = (rng() * 2 - 1) * WIND_MAX_MPS
  return {
    phase: 'idle',
    elapsedMs: 0,
    x: START_X_M + startOffset,
    y: START_ALTITUDE_M,
    z: 0,
    speed: FORWARD_SPEED_MPS,
    vspeed: BASE_DESCENT_MPS,
    pitch: 0,
    roll: 0,
    input: { left: false, right: false, up: false, down: false },
    windX: 0,
    windTarget: firstWind,
    windTimerMs: 0,
    animMs: 0,
    touchdownOffset: null,
    touchdownRate: null,
    score: 0,
    outcome: 'none',
    crashKind: null,
    engineFire: null,
    failing: false,
  }
}

export function startGame(rng: () => number = Math.random): LandingState {
  return { ...createInitialState(rng), phase: 'flying' }
}

/** Press or release a control. Only meaningful while flying. */
export function setInput(state: LandingState, axis: Axis, pressed: boolean): LandingState {
  if (state.phase !== 'flying') return state
  if (state.input[axis] === pressed) return state
  return { ...state, input: { ...state.input, [axis]: pressed } }
}

/** Ease a value toward a target by `rate` per second, clamped by the dt step. */
function ease(current: number, target: number, ratePerS: number, dt: number): number {
  const step = ratePerS * dt
  const diff = target - current
  if (Math.abs(diff) <= step) return target
  return current + Math.sign(diff) * step
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/**
 * Judge a touchdown. Pure: given the lateral offset from the centerline and
 * the vertical speed at wheel contact, decide landed vs crashed and the score.
 */
export function judgeLanding(
  offsetFromCenter: number,
  touchdownVspeed: number,
  zAtTouchdown: number
): { landed: boolean; centerScore: number; flareBonus: number; score: number; crashKind: CrashKind | null } {
  const absOffset = Math.abs(offsetFromCenter)
  if (zAtTouchdown < RUNWAY_START_M) {
    return { landed: false, centerScore: 0, flareBonus: 0, score: 0, crashKind: 'short' }
  }
  if (zAtTouchdown > RUNWAY_END_M) {
    return { landed: false, centerScore: 0, flareBonus: 0, score: 0, crashKind: 'overshoot' }
  }
  if (absOffset > RUNWAY_HALF_WIDTH_M) {
    return { landed: false, centerScore: 0, flareBonus: 0, score: 0, crashKind: 'side' }
  }
  if (touchdownVspeed < HARD_LANDING_MPS) {
    return { landed: false, centerScore: 0, flareBonus: 0, score: 0, crashKind: 'hard' }
  }
  // On the pavement and gentle enough to roll out.
  const centerScore = Math.round(
    CENTERLINE_MAX * (1 - absOffset / RUNWAY_HALF_WIDTH_M)
  )
  // Flare bonus: interpolate from SOFT (full bonus) to HARD (zero).
  const softRange = SOFT_LANDING_MPS - HARD_LANDING_MPS // positive
  const t = clamp((touchdownVspeed - HARD_LANDING_MPS) / softRange, 0, 1)
  const flareBonus = Math.round(FLARE_MAX * t)
  return {
    landed: true,
    centerScore,
    flareBonus,
    score: centerScore + flareBonus,
    crashKind: null,
  }
}

/** Rating label for the score page. */
export function ratingFor(score: number): string {
  if (score >= 95) return 'PERFECT LANDING'
  if (score >= 80) return 'GREAT LANDING'
  if (score >= 55) return 'GOOD LANDING'
  if (score >= 25) return 'ROUGH LANDING'
  return 'BARELY MADE IT'
}

/** Human explanation for a crash, for the score page. */
export function crashReason(kind: CrashKind): string {
  switch (kind) {
    case 'short':
      return 'You touched down before the runway — the plane hit the grass.'
    case 'side':
      return 'You landed off the side of the runway.'
    case 'hard':
      return 'You slammed down too hard — the landing gear collapsed.'
    case 'overshoot':
      return 'You overran the far end of the runway.'
    case 'fuel':
      return 'You ran out of fuel before reaching the runway.'
  }
}

function beginCrash(s: LandingState, kind: CrashKind): LandingState {
  return {
    ...s,
    phase: 'crashing',
    animMs: 0,
    outcome: 'crashed',
    crashKind: kind,
    score: 0,
    // A crash kills the descent and lets the animation slide/skid to a stop.
    vspeed: 0,
    y: Math.max(0, s.y * 0.3),
  }
}

function beginTaxi(s: LandingState, judged: ReturnType<typeof judgeLanding>): LandingState {
  return {
    ...s,
    phase: 'taxiing',
    animMs: 0,
    y: 0,
    vspeed: 0,
    pitch: 0,
    roll: 0,
    outcome: 'landed',
    score: judged.score,
    touchdownOffset: Math.abs(s.x),
    touchdownRate: s.vspeed,
    input: { left: false, right: false, up: false, down: false },
  }
}

/**
 * Advance the simulation by dtMs. Never mutates the input state.
 * `rng` is injectable for deterministic tests (wind gusts).
 */
export function tick(
  state: LandingState,
  dtMs: number,
  rng: () => number = Math.random
): LandingState {
  if (state.phase !== 'flying' && state.phase !== 'taxiing' && state.phase !== 'crashing') {
    return state
  }
  const dt = dtMs / 1000
  const s: LandingState = { ...state, elapsedMs: state.elapsedMs + dtMs }

  if (s.phase === 'flying') {
    // --- Inputs → eased pitch and roll ---
    const pitchTarget = (s.input.up ? 1 : 0) + (s.input.down ? -1 : 0)
    const rollTarget = (s.input.right ? 1 : 0) + (s.input.left ? -1 : 0)
    s.pitch = ease(s.pitch, pitchTarget, PITCH_EASE_PER_S, dt)
    s.roll = ease(s.roll, rollTarget, ROLL_EASE_PER_S, dt)

    // --- Wind gusts ---
    s.windTimerMs += dtMs
    if (s.windTimerMs >= WIND_GUST_INTERVAL_MS) {
      s.windTimerMs = 0
      s.windTarget = (rng() * 2 - 1) * WIND_MAX_MPS
    }
    s.windX += (s.windTarget - s.windX) * Math.min(1, WIND_EASE_PER_S * dt)

    // --- Mid-approach emergency: the left engine catches fire ---
    if (!s.engineFire && s.elapsedMs >= ENGINE_FIRE_AT_MS) {
      s.engineFire = 'left'
    }

    // --- Physics ---
    const lateral = s.roll * LATERAL_SPEED_MPS + s.windX
    s.x = clamp(s.x + lateral * dt, -MAX_LATERAL_ABS_M, MAX_LATERAL_ABS_M)
    if (s.failing) {
      // Both engines are gone: nothing left to hold altitude with — the dive steepens.
      s.vspeed = (BASE_DESCENT_MPS + s.pitch * PITCH_AUTHORITY_MPS) * FAILING_VSPEED_MULT
    } else {
      s.vspeed = BASE_DESCENT_MPS + s.pitch * PITCH_AUTHORITY_MPS
    }
    s.y += s.vspeed * dt
    s.z += s.speed * dt

    // --- Resolve the approach ---
    if (s.y <= 0) {
      if (s.failing) return beginCrash(s, 'overshoot')
      const judged = judgeLanding(s.x, s.vspeed, s.z)
      return judged.landed ? beginTaxi(s, judged) : beginCrash(s, judged.crashKind!)
    }
    if (s.z > RUNWAY_END_M) {
      // No pavement left under the flight path: both engines give out and the
      // plane dives into the ground wherever it happens to be.
      return { ...s, failing: true, engineFire: 'both' }
    }
    if (s.elapsedMs >= MAX_FLIGHT_MS) {
      return beginCrash(s, 'fuel')
    }
    return s
  }

  // --- Post-touchdown phases ---
  s.animMs += dtMs
  if (s.phase === 'taxiing') {
    s.speed = Math.max(0, s.speed - TAXI_DECEL_MPSS * dt)
    s.z += s.speed * dt
    // Keep easing toward the centerline a touch as it rolls out (visual nicety).
    s.roll = ease(s.roll, 0, ROLL_EASE_PER_S, dt)
    // Touched down so late (or so fast) that the rollout runs off the far end.
    if (s.z > RUNWAY_END_M) {
      return beginCrash({ ...s, phase: 'taxiing' }, 'overshoot')
    }
    if (s.speed <= TAXI_STOP_SPEED_MPS) {
      return { ...s, speed: 0, phase: 'over' }
    }
    return s
  }

  // crashing
  s.speed = Math.max(0, s.speed - CRASH_DECEL_MPSS * dt)
  s.z += s.speed * dt
  if (s.animMs >= CRASH_ANIM_MS) {
    return { ...s, speed: 0, phase: 'over' }
  }
  return s
}
