// Stunt Plane Challenge game logic — pure functions, no React, no DOM.
// Fly through rings, perform stunts (rolls, loops, dives), rack up points with combo multipliers.

export const GAME_DURATION_MS = 90_000
export const GATE_COUNT = 25
export const COURSE_LENGTH = 2500
export const COURSE_WIDTH = 400
export const GATE_RADIUS = 12
export const PLANE_SPEED_BASE = 60
export const PLANE_SPEED_BOOST = 100
export const BOOST_DURATION_MS = 2000
export const BOOST_COOLDOWN_MS = 4000

// Scoring
export const POINTS_PER_GATE = 100
export const POINTS_ROLL = 150
export const POINTS_LOOP = 300
export const POINTS_DIVE = 200
export const COMBO_DECAY_MS = 3000
export const MAX_COMBO = 5

// Stunt detection thresholds
export const ROLL_THRESHOLD = Math.PI * 1.8 // ~324 degrees of roll
export const LOOP_THRESHOLD = Math.PI * 1.8 // ~324 degrees of pitch
export const DIVE_SPEED_THRESHOLD = 25 // vertical speed threshold
export const DIVE_DURATION_MS = 1500

// Physics
export const PITCH_RATE = 2.0
export const ROLL_RATE = 3.0
export const YAW_RATE = 1.5
export const GRAVITY = 15
export const LIFT_FACTOR = 0.8
export const MAX_PITCH = Math.PI / 2.5
export const GROUND_LEVEL = 5

export type Phase = 'idle' | 'playing' | 'over'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Gate {
  position: Vec3
  heading: number
  passed: boolean
}

export interface PlaneState {
  position: Vec3
  velocity: Vec3
  pitch: number // nose up/down
  roll: number // bank left/right
  yaw: number // heading
  speed: number
}

export interface StuntState {
  rollAccum: number
  pitchAccum: number
  diveTimer: number
  lastRollDir: number
  lastPitchDir: number
}

export interface ControlState {
  pitchUp: boolean
  pitchDown: boolean
  rollLeft: boolean
  rollRight: boolean
  boost: boolean
  mouseX: number // -1 to 1, for yaw
  mouseY: number // -1 to 1, for pitch (optional)
}

export interface GameState {
  phase: Phase
  plane: PlaneState
  gates: Gate[]
  currentGateIndex: number
  stunt: StuntState
  control: ControlState
  score: number
  combo: number
  comboTimer: number
  elapsedMs: number
  boostTimer: number
  boostCooldown: number
  lastStuntName: string | null
  lastStuntTime: number
  justPassedGate: boolean
  justDidStunt: boolean
  /** Elapsed time (ms) when the player cleared all 25 rings; null until then */
  finishedAtMs: number | null
}

function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z }
}

function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s }
}

function lengthVec3(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = lengthVec3(v)
  if (len < 0.0001) return { x: 0, y: 0, z: 1 }
  return scaleVec3(v, 1 / len)
}

function distanceVec3(a: Vec3, b: Vec3): number {
  return lengthVec3({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
}

/** Generate gates along a winding course */
export function generateGates(rng: () => number = Math.random): Gate[] {
  const rawPositions: Vec3[] = []
  const segmentLength = COURSE_LENGTH / GATE_COUNT

  for (let i = 0; i < GATE_COUNT; i++) {
    const t = i / GATE_COUNT
    // Winding path with some randomness
    const baseX = Math.sin(t * Math.PI * 3) * (COURSE_WIDTH * 0.3)
    const offsetX = (rng() - 0.5) * 60
    const x = baseX + offsetX

    // Varying altitude
    const baseY = 40 + Math.sin(t * Math.PI * 2) * 25
    const offsetY = (rng() - 0.5) * 20
    const y = Math.max(GROUND_LEVEL + 15, baseY + offsetY)

    const z = (i + 1) * segmentLength
    rawPositions.push(vec3(x, y, z))
  }

  // Add final target for last gate heading calculation
  rawPositions.push(vec3(0, 40, COURSE_LENGTH + segmentLength))

  const gates: Gate[] = []
  for (let i = 0; i < GATE_COUNT; i++) {
    const curr = rawPositions[i]
    const next = rawPositions[i + 1]
    const dx = next.x - curr.x
    const dz = next.z - curr.z
    const heading = Math.atan2(dx, dz)

    gates.push({
      position: curr,
      heading,
      passed: false,
    })
  }

  return gates
}

export function createInitialState(rng: () => number = Math.random): GameState {
  return {
    phase: 'idle',
    plane: {
      position: vec3(0, 50, -100),
      velocity: vec3(0, 0, PLANE_SPEED_BASE),
      pitch: 0,
      roll: 0,
      yaw: 0,
      speed: PLANE_SPEED_BASE,
    },
    gates: generateGates(rng),
    currentGateIndex: 0,
    stunt: {
      rollAccum: 0,
      pitchAccum: 0,
      diveTimer: 0,
      lastRollDir: 0,
      lastPitchDir: 0,
    },
    control: {
      pitchUp: false,
      pitchDown: false,
      rollLeft: false,
      rollRight: false,
      boost: false,
      mouseX: 0,
      mouseY: 0,
    },
    score: 0,
    combo: 1,
    comboTimer: 0,
    elapsedMs: 0,
    boostTimer: 0,
    boostCooldown: 0,
    lastStuntName: null,
    lastStuntTime: 0,
    justPassedGate: false,
    justDidStunt: false,
    finishedAtMs: null,
  }
}

export function startGame(rng: () => number = Math.random): GameState {
  const state = createInitialState(rng)
  return { ...state, phase: 'playing' }
}

export function setControl(
  state: GameState,
  key: keyof ControlState,
  value: boolean | number
): GameState {
  if (state.phase !== 'playing') return state
  if (state.control[key] === value) return state
  return { ...state, control: { ...state.control, [key]: value } }
}

export function setMouseInput(
  state: GameState,
  mouseX: number,
  mouseY: number
): GameState {
  if (state.phase !== 'playing') return state
  return {
    ...state,
    control: { ...state.control, mouseX, mouseY },
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function wrapAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2
  while (angle < -Math.PI) angle += Math.PI * 2
  return angle
}

/** Check if the plane passed through a gate */
function checkGatePass(
  prevPos: Vec3,
  newPos: Vec3,
  gate: Gate
): boolean {
  // Simple check: plane crossed the gate's Z plane and is within radius
  if (gate.passed) return false
  const gateZ = gate.position.z
  if (prevPos.z < gateZ && newPos.z >= gateZ) {
    // Interpolate position at gate Z
    const t = (gateZ - prevPos.z) / (newPos.z - prevPos.z)
    const crossX = prevPos.x + t * (newPos.x - prevPos.x)
    const crossY = prevPos.y + t * (newPos.y - prevPos.y)
    const dist = Math.sqrt(
      (crossX - gate.position.x) ** 2 + (crossY - gate.position.y) ** 2
    )
    return dist <= GATE_RADIUS
  }
  return false
}

/** Detect completed stunts based on accumulated rotation */
function detectStunts(
  stunt: StuntState,
  prevStunt: StuntState,
  verticalSpeed: number
): { name: string; points: number } | null {
  // Roll detection
  if (Math.abs(stunt.rollAccum) >= ROLL_THRESHOLD) {
    return { name: 'BARREL ROLL', points: POINTS_ROLL }
  }

  // Loop detection
  if (Math.abs(stunt.pitchAccum) >= LOOP_THRESHOLD) {
    return { name: 'LOOP', points: POINTS_LOOP }
  }

  // Dive detection
  if (stunt.diveTimer >= DIVE_DURATION_MS && verticalSpeed < -DIVE_SPEED_THRESHOLD) {
    return { name: 'POWER DIVE', points: POINTS_DIVE }
  }

  return null
}

export function tick(
  state: GameState,
  dtMs: number,
  rng: () => number = Math.random
): GameState {
  if (state.phase !== 'playing') return state

  const dt = dtMs / 1000
  let s: GameState = {
    ...state,
    elapsedMs: state.elapsedMs + dtMs,
    justPassedGate: false,
    justDidStunt: false,
  }

  // Check game over
  if (s.elapsedMs >= GAME_DURATION_MS) {
    // Time bonus for remaining gates? No, just end
    return { ...s, phase: 'over' }
  }

  // Update boost state
  if (s.boostTimer > 0) {
    s.boostTimer = Math.max(0, s.boostTimer - dtMs)
    if (s.boostTimer === 0) {
      s.boostCooldown = BOOST_COOLDOWN_MS
    }
  }
  if (s.boostCooldown > 0) {
    s.boostCooldown = Math.max(0, s.boostCooldown - dtMs)
  }

  // Handle boost activation
  if (s.control.boost && s.boostTimer === 0 && s.boostCooldown === 0) {
    s.boostTimer = BOOST_DURATION_MS
  }

  // Determine target speed
  const targetSpeed = s.boostTimer > 0 ? PLANE_SPEED_BOOST : PLANE_SPEED_BASE
  const speedLerp = s.boostTimer > 0 ? 3 : 2
  const newSpeed = s.plane.speed + (targetSpeed - s.plane.speed) * speedLerp * dt

  // Control inputs
  let pitchInput = 0
  let rollInput = 0
  let yawInput = 0

  if (s.control.pitchUp) pitchInput += 1
  if (s.control.pitchDown) pitchInput -= 1
  // Add mouse Y contribution to pitch
  pitchInput += s.control.mouseY * 0.5

  if (s.control.rollLeft) rollInput -= 1
  if (s.control.rollRight) rollInput += 1

  // Mouse X controls yaw
  yawInput = s.control.mouseX * 0.8

  // Update plane rotation
  let newPitch = s.plane.pitch + pitchInput * PITCH_RATE * dt
  let newRoll = s.plane.roll + rollInput * ROLL_RATE * dt

  // Auto-level wings slightly when no roll input is given
  if (rollInput === 0) {
    newRoll = newRoll * (1 - 2 * dt)
    if (Math.abs(newRoll) < 0.01) newRoll = 0
  }

  // Bank-to-turn: rolling the plane causes it to turn (yaw change proportional to roll angle and speed)
  const bankTurnRate = -Math.sin(newRoll) * 2.2 * (newSpeed / PLANE_SPEED_BASE)
  let newYaw = s.plane.yaw + (yawInput * YAW_RATE + bankTurnRate) * dt

  // Clamp pitch to prevent going completely vertical
  newPitch = clamp(newPitch, -MAX_PITCH, MAX_PITCH)
  // Roll wraps around
  newRoll = wrapAngle(newRoll)
  newYaw = wrapAngle(newYaw)

  // Track stunt accumulation
  let newStunt = { ...s.stunt }

  // Roll accumulation (reset if direction changes)
  const rollDelta = rollInput * ROLL_RATE * dt
  if (rollInput !== 0) {
    if (Math.sign(rollInput) !== newStunt.lastRollDir && newStunt.lastRollDir !== 0) {
      newStunt.rollAccum = 0
    }
    newStunt.rollAccum += Math.abs(rollDelta)
    newStunt.lastRollDir = Math.sign(rollInput)
  } else {
    // Decay accumulation when not rolling
    newStunt.rollAccum *= 0.95
    if (Math.abs(newStunt.rollAccum) < 0.1) newStunt.rollAccum = 0
  }

  // Pitch accumulation for loops
  const pitchDelta = pitchInput * PITCH_RATE * dt
  if (pitchInput !== 0) {
    if (Math.sign(pitchInput) !== newStunt.lastPitchDir && newStunt.lastPitchDir !== 0) {
      newStunt.pitchAccum = 0
    }
    newStunt.pitchAccum += Math.abs(pitchDelta)
    newStunt.lastPitchDir = Math.sign(pitchInput)
  } else {
    newStunt.pitchAccum *= 0.95
    if (Math.abs(newStunt.pitchAccum) < 0.1) newStunt.pitchAccum = 0
  }

  // Calculate forward direction based on yaw and pitch
  const cosP = Math.cos(newPitch)
  const sinP = Math.sin(newPitch)
  const cosY = Math.cos(newYaw)
  const sinY = Math.sin(newYaw)

  const forward: Vec3 = {
    x: sinY * cosP,
    y: sinP,
    z: cosY * cosP,
  }

  // Apply lift based on pitch (pulling up gives lift)
  const lift = sinP * LIFT_FACTOR * newSpeed * dt

  // Calculate new velocity
  const baseVelocity = scaleVec3(forward, newSpeed)
  let newVelocity: Vec3 = {
    x: baseVelocity.x,
    y: baseVelocity.y + lift - GRAVITY * dt,
    z: baseVelocity.z,
  }

  // Track dive timer
  if (newVelocity.y < -DIVE_SPEED_THRESHOLD) {
    newStunt.diveTimer += dtMs
  } else {
    newStunt.diveTimer = 0
  }

  // Calculate new position
  const prevPos = s.plane.position
  let newPos = addVec3(prevPos, scaleVec3(newVelocity, dt))

  // Ground collision - bounce back up with penalty
  if (newPos.y < GROUND_LEVEL) {
    newPos.y = GROUND_LEVEL
    newVelocity.y = Math.abs(newVelocity.y) * 0.3
    newPitch = Math.max(0, newPitch) // Force nose up
    // Could add score penalty or end game on hard crash
  }

  // Sky ceiling
  if (newPos.y > 200) {
    newPos.y = 200
    newVelocity.y = Math.min(0, newVelocity.y)
  }

  // Update plane state
  s.plane = {
    position: newPos,
    velocity: newVelocity,
    pitch: newPitch,
    roll: newRoll,
    yaw: newYaw,
    speed: newSpeed,
  }

  // Check gate passing
  let newGates = s.gates
  let newScore = s.score
  let newCombo = s.combo
  let newComboTimer = s.comboTimer
  let newCurrentGateIndex = s.currentGateIndex

  if (s.currentGateIndex < s.gates.length) {
    const gate = s.gates[s.currentGateIndex]
    if (checkGatePass(prevPos, newPos, gate)) {
      // Passed through gate!
      newGates = s.gates.map((g, i) =>
        i === s.currentGateIndex ? { ...g, passed: true } : g
      )
      const gatePoints = POINTS_PER_GATE * newCombo
      newScore += gatePoints
      newCombo = Math.min(MAX_COMBO, newCombo + 1)
      newComboTimer = COMBO_DECAY_MS
      newCurrentGateIndex++
      s.justPassedGate = true
    }
  }

  // Check for completed stunts
  const detectedStunt = detectStunts(newStunt, s.stunt, newVelocity.y)
  if (detectedStunt) {
    const stuntPoints = detectedStunt.points * newCombo
    newScore += stuntPoints
    newCombo = Math.min(MAX_COMBO, newCombo + 1)
    newComboTimer = COMBO_DECAY_MS
    s.lastStuntName = detectedStunt.name
    s.lastStuntTime = s.elapsedMs
    s.justDidStunt = true
    // Reset stunt accumulators
    newStunt = {
      rollAccum: 0,
      pitchAccum: 0,
      diveTimer: 0,
      lastRollDir: 0,
      lastPitchDir: 0,
    }
  }

  // Combo decay
  if (newComboTimer > 0) {
    newComboTimer -= dtMs
    if (newComboTimer <= 0) {
      newCombo = 1
      newComboTimer = 0
    }
  }

  // Check if all gates passed
  if (newCurrentGateIndex >= newGates.length) {
    // Record the course completion time (all 25 rings cleared)
    const finishedAtMs = s.finishedAtMs ?? s.elapsedMs
    // Bonus for completing the course! Faster finish = bigger bonus
    const timeRemaining = GAME_DURATION_MS - s.elapsedMs
    const timeBonus = Math.floor(timeRemaining / 100) * 10
    newScore += timeBonus
    return { ...s, phase: 'over', score: newScore, gates: newGates, finishedAtMs }
  }

  s.stunt = newStunt
  s.gates = newGates
  s.score = newScore
  s.combo = newCombo
  s.comboTimer = newComboTimer
  s.currentGateIndex = newCurrentGateIndex

  return s
}

/** Get the next gate the player should aim for */
export function getNextGate(state: GameState): Gate | null {
  if (state.currentGateIndex >= state.gates.length) return null
  return state.gates[state.currentGateIndex]
}

/** Calculate distance to next gate */
export function getDistanceToNextGate(state: GameState): number {
  const gate = getNextGate(state)
  if (!gate) return 0
  return distanceVec3(state.plane.position, gate.position)
}
