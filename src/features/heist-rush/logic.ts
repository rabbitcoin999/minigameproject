// Heist Rush game logic — pure functions, no React

import type {
  StageKey,
  StageResult,
  GameState,
  MathLockProblem,
  WireConnectWire,
  MemoryCodeSequence,
  GoldRushBar,
  GetawayState,
  GetawayObstacle,
} from './types.ts'

import {
  STAGE_CONFIGS,
  PENALTIES,
  MATH_LOCK_PROBLEMS_PER_STAGE,
  WIRE_CONNECT_PAIRS,
  MEMORY_CODE_SEQUENCE_LENGTH,
  MEMORY_CODE_TOTAL_ROUNDS,
  GOLD_RUSH_DURATION_MS,
  GOLD_RUSH_GRID_SIZE,
  GOLD_RUSH_BAR_COUNT,
  GETAWAY_DURATION_MS,
  GETAWAY_OBSTACLE_COUNT,
  GETAWAY_LANES,
  GETAWAY_STUN_MS,
  TRANSITION_DURATION_MS,
  GETAWAY_LANE_X,
  GETAWAY_PLAYER_Y,
  generateMathProblems,
  generateWires,
  generateSequence,
  generateGoldBarPositions,
  generateObstacles,
} from './constants.ts'

// Re-export constants for convenience
export {
  STAGE_CONFIGS,
  PENALTIES,
  MATH_LOCK_PROBLEMS_PER_STAGE,
  WIRE_CONNECT_PAIRS,
  MEMORY_CODE_SEQUENCE_LENGTH,
  MEMORY_CODE_TOTAL_ROUNDS,
  GOLD_RUSH_DURATION_MS,
  GOLD_RUSH_GRID_SIZE,
  GOLD_RUSH_BAR_COUNT,
  GETAWAY_DURATION_MS,
  GETAWAY_OBSTACLE_COUNT,
  GETAWAY_LANES,
  GETAWAY_STUN_MS,
  TRANSITION_DURATION_MS,
  GETAWAY_LANE_X,
  GETAWAY_PLAYER_Y,
  generateMathProblems,
  generateWires,
  generateSequence,
  generateGoldBarPositions,
  generateObstacles,
}

// Re-export types
export type {
  StageKey,
  StageResult,
  GameState,
  MathLockProblem,
  WireConnectWire,
  MemoryCodeSequence,
  GoldRushBar,
  GetawayState,
  GetawayObstacle,
}

// ============================================================
// Math Lock Logic
// ============================================================

export interface MathLockState {
  problems: MathLockProblem[]
  currentIndex: number
  playerAnswer: string
  wrongAttempts: number
  completed: boolean
  startTime: number
}

export function createMathLockState(): MathLockState {
  return {
    problems: generateMathProblems(MATH_LOCK_PROBLEMS_PER_STAGE),
    currentIndex: 0,
    playerAnswer: '',
    wrongAttempts: 0,
    completed: false,
    startTime: Date.now(),
  }
}

export function submitMathLockAnswer(state: MathLockState, answer: number): MathLockState {
  if (state.completed) return state

  const currentProblem = state.problems[state.currentIndex]
  const isCorrect = answer === currentProblem.answer

  if (isCorrect) {
    const nextIndex = state.currentIndex + 1
    return {
      ...state,
      currentIndex: nextIndex,
      playerAnswer: '',
      completed: nextIndex >= state.problems.length,
    }
  } else {
    return {
      ...state,
      playerAnswer: '',
      wrongAttempts: state.wrongAttempts + 1,
    }
  }
}

export function calculateMathLockResult(state: MathLockState): StageResult {
  const elapsedMs = Date.now() - state.startTime
  const penaltiesMs = state.wrongAttempts * PENALTIES.mathLockWrong
  return {
    stageKey: 'math-lock',
    elapsedMs,
    penaltiesMs,
    success: state.completed,
  }
}

// ============================================================
// Wire Connect Logic
// ============================================================

export interface WireConnectState {
  wires: WireConnectWire[]
  selectedLeftId: number | null
  wrongAttempts: number
  completed: boolean
  startTime: number
}

export function createWireConnectState(wires: WireConnectWire[]): WireConnectState {
  return {
    wires,
    selectedLeftId: null,
    wrongAttempts: 0,
    completed: false,
    startTime: Date.now(),
  }
}

export function selectWire(state: WireConnectState, wireId: number, isLeft: boolean): WireConnectState {
  if (state.completed) return state

  if (isLeft) {
    // Selecting a left wire
    if (state.selectedLeftId === wireId) {
      // Deselect
      return { ...state, selectedLeftId: null }
    }
    return { ...state, selectedLeftId: wireId }
  } else {
    // Clicking a right wire
    if (state.selectedLeftId === null) return state

    const leftWire = state.wires.find((w) => w.id === state.selectedLeftId)
    const rightWire = state.wires.find((w) => w.id === wireId)

    if (!leftWire || !rightWire) return state

    const isMatch = leftWire.color === rightWire.color

    const newWires = state.wires.map((w) => {
      if (w.id === leftWire.id || w.id === rightWire.id) {
        return { ...w, connected: true, matchedWith: isMatch ? (w.id === leftWire.id ? rightWire.id : leftWire.id) : undefined }
      }
      return w
    })

    if (isMatch) {
      // Check if all pairs matched
      const allConnected = newWires.every((w) => w.connected)
      return {
        ...state,
        wires: newWires,
        selectedLeftId: null,
        completed: allConnected,
      }
    } else {
      // Wrong match - reset after brief delay (handled by component)
      return {
        ...state,
        wires: newWires,
        selectedLeftId: null,
        wrongAttempts: state.wrongAttempts + 1,
      }
    }
  }
}

export function resetWrongWires(state: WireConnectState): WireConnectState {
  return {
    ...state,
    wires: state.wires.map((w) => ({
      ...w,
      connected: false,
      matchedWith: undefined,
    })),
  }
}

export function calculateWireConnectResult(state: WireConnectState): StageResult {
  const elapsedMs = Date.now() - state.startTime
  const penaltiesMs = state.wrongAttempts * PENALTIES.wireConnectWrong
  return {
    stageKey: 'wire-connect',
    elapsedMs,
    penaltiesMs,
    success: state.completed,
  }
}

// ============================================================
// Memory Code Logic
// ============================================================

export interface MemoryCodeState {
  sequence: number[]
  currentIndex: number
  playerInput: number[]
  round: number
  showing: boolean
  showIndex: number
  wrongAttempts: number
  completed: boolean
  startTime: number
}

export function createMemoryCodeState(): MemoryCodeState {
  return {
    sequence: generateSequence(MEMORY_CODE_SEQUENCE_LENGTH),
    currentIndex: 0,
    playerInput: [],
    round: 1,
    showing: true,
    showIndex: 0,
    wrongAttempts: 0,
    completed: false,
    startTime: Date.now(),
  }
}

export function advanceMemoryCodeShow(state: MemoryCodeState): MemoryCodeState {
  if (!state.showing) return state

  const nextShowIndex = state.showIndex + 1
  if (nextShowIndex >= state.sequence.length) {
    // End of sequence - shown once, switch to player input
    return {
      ...state,
      showing: false,
      showIndex: 0,
      playerInput: [],
    }
  }
  return { ...state, showIndex: nextShowIndex }
}

export function handleMemoryCodeInput(state: MemoryCodeState, buttonIndex: number): MemoryCodeState {
  if (state.showing || state.completed) return state

  const newInput = [...state.playerInput, buttonIndex]
  const expectedButton = state.sequence[state.currentIndex]
  const isCorrect = buttonIndex === expectedButton

  if (!isCorrect) {
    // Wrong - penalty and replay this round (same round number, new sequence)
    return {
      ...state,
      sequence: generateSequence(MEMORY_CODE_SEQUENCE_LENGTH),
      currentIndex: 0,
      playerInput: [],
      showing: true,
      showIndex: 0,
      wrongAttempts: state.wrongAttempts + 1,
    }
  }

  const nextIndex = state.currentIndex + 1
  if (nextIndex >= state.sequence.length) {
    // Round complete - advance to next round or finish the stage
    if (state.round >= MEMORY_CODE_TOTAL_ROUNDS) {
      return {
        ...state,
        completed: true,
        playerInput: newInput,
      }
    }
    return {
      ...state,
      sequence: generateSequence(MEMORY_CODE_SEQUENCE_LENGTH),
      currentIndex: 0,
      playerInput: [],
      round: state.round + 1,
      showing: true,
      showIndex: 0,
    }
  }

  return {
    ...state,
    currentIndex: nextIndex,
    playerInput: newInput,
  }
}

export function calculateMemoryCodeResult(state: MemoryCodeState): StageResult {
  const elapsedMs = Date.now() - state.startTime
  const penaltiesMs = state.wrongAttempts * PENALTIES.memoryCodeMistake
  return {
    stageKey: 'memory-code',
    elapsedMs,
    penaltiesMs,
    success: state.completed,
  }
}

// ============================================================
// Gold Rush Logic
// ============================================================

export interface GoldRushState {
  bars: GoldRushBar[]
  collectedCount: number
  elapsedMs: number
  completed: boolean
  startTime: number
}

export function createGoldRushState(gridSize: number, barCount: number): GoldRushState {
  const positions = generateGoldBarPositions(gridSize, barCount)
  const bars: GoldRushBar[] = positions.map((pos, i) => ({
    id: i,
    x: pos.x,
    y: pos.y,
    collected: false,
    spawnTime: Date.now(),
  }))

  return {
    bars,
    collectedCount: 0,
    elapsedMs: 0,
    completed: false,
    startTime: Date.now(),
  }
}

export function collectGoldBar(state: GoldRushState, barId: number): GoldRushState {
  if (state.completed) return state

  const bar = state.bars.find((b) => b.id === barId)
  if (!bar || bar.collected) return state

  return {
    ...state,
    bars: state.bars.map((b) => (b.id === barId ? { ...b, collected: true } : b)),
    collectedCount: state.collectedCount + 1,
  }
}

// Update gold rush time. `currentTime` and `state.startTime` must share the same
// time base (either both Date.now() or both performance.now()).
export function updateGoldRushTime(state: GoldRushState, currentTime: number): GoldRushState {
  const elapsedMs = Math.max(0, currentTime - state.startTime)
  const completed = elapsedMs >= GOLD_RUSH_DURATION_MS

  return {
    ...state,
    elapsedMs: Math.min(elapsedMs, GOLD_RUSH_DURATION_MS),
    completed: completed || state.completed,
  }
}

export function calculateGoldRushResult(state: GoldRushState): StageResult {
  const elapsedMs = state.elapsedMs
  // Time bonus: each collected bar reduces total time by 1000ms (handled in orchestrator)
  const penaltiesMs = 0 // No penalties in gold rush, only bonuses
  return {
    stageKey: 'gold-rush',
    elapsedMs,
    penaltiesMs,
    success: true, // Always completable
  }
}

// ============================================================
// Getaway Logic
// ============================================================

export interface GetawayStateLogic {
  playerLane: number
  playerY: number
  obstacles: GetawayObstacle[]
  speed: number
  stunnedUntil: number
  elapsedMs: number
  hitCount: number
  completed: boolean
  startTime: number
}

export function createGetawayState(obstacles: GetawayObstacle[]): GetawayStateLogic {
  return {
    playerLane: 1, // middle lane
    playerY: 85,
    obstacles,
    speed: 1,
    stunnedUntil: 0,
    elapsedMs: 0,
    hitCount: 0,
    completed: false,
    startTime: Date.now(),
  }
}

export function movePlayer(state: GetawayStateLogic, direction: -1 | 1, currentTime: number): GetawayStateLogic {
  if (state.completed || currentTime < state.stunnedUntil) return state

  const newLane = Math.max(0, Math.min(2, state.playerLane + direction))
  return { ...state, playerLane: newLane }
}

export function updateGetaway(state: GetawayStateLogic, currentTime: number, deltaMs: number): GetawayStateLogic {
  if (state.completed) return state

  const elapsedMs = currentTime - state.startTime
  if (elapsedMs >= GETAWAY_DURATION_MS) {
    return { ...state, elapsedMs: GETAWAY_DURATION_MS, completed: true }
  }

  // Move obstacles down (toward player) — ~0.06%/ms = ~2s to cross screen
  const obstacleSpeed = 0.06 // % per ms
  const newObstacles = state.obstacles.map((obs) => ({
    ...obs,
    y: obs.y + obstacleSpeed * deltaMs,
    passed: obs.y + obstacleSpeed * deltaMs > 100 ? true : obs.passed,
  }))

  // Check collisions
  let hitCount = state.hitCount
  let stunnedUntil = state.stunnedUntil

  const playerObstacle = newObstacles.find(
    (obs) => obs.lane === state.playerLane && obs.y > 80 && obs.y < 95 && !obs.passed
  )

  if (playerObstacle && currentTime >= state.stunnedUntil) {
    hitCount += 1
    stunnedUntil = currentTime + GETAWAY_STUN_MS
  }

  return {
    ...state,
    obstacles: newObstacles,
    elapsedMs,
    hitCount,
    stunnedUntil,
  }
}

export function calculateGetawayResult(state: GetawayStateLogic): StageResult {
  const elapsedMs = state.elapsedMs
  const penaltiesMs = state.hitCount * PENALTIES.getawayHit
  return {
    stageKey: 'getaway',
    elapsedMs,
    penaltiesMs,
    success: true, // Always completable
  }
}

// ============================================================
// Game Orchestration Logic
// ============================================================

export interface HeistRushGameState {
  currentStageIndex: number
  phase: 'idle' | 'playing' | 'transition' | 'complete'
  stageResults: StageResult[]
  totalElapsedMs: number
  totalPenaltiesMs: number
  isTransitioning: boolean
  transitionText: string
}

export function createInitialGameState(): HeistRushGameState {
  return {
    currentStageIndex: 0,
    phase: 'idle',
    stageResults: [],
    totalElapsedMs: 0,
    totalPenaltiesMs: 0,
    isTransitioning: false,
    transitionText: '',
  }
}

export function startGame(state: HeistRushGameState): HeistRushGameState {
  return {
    ...state,
    phase: 'playing',
    currentStageIndex: 0,
    stageResults: [],
    totalElapsedMs: 0,
    totalPenaltiesMs: 0,
  }
}

export function completeStage(
  state: HeistRushGameState,
  stageResult: StageResult
): HeistRushGameState {
  const newResults = [...state.stageResults, stageResult]
  const totalPenaltiesMs = newResults.reduce((sum, r) => sum + r.penaltiesMs, 0)
  const totalElapsedMs = newResults.reduce((sum, r) => sum + r.elapsedMs, 0)

  const nextStageIndex = state.currentStageIndex + 1
  const isComplete = nextStageIndex >= STAGE_CONFIGS.length

  if (isComplete) {
    return {
      ...state,
      stageResults: newResults,
      totalElapsedMs,
      totalPenaltiesMs,
      phase: 'complete',
      currentStageIndex: nextStageIndex,
    }
  }

  // Transition to next stage
  const nextStage = STAGE_CONFIGS[nextStageIndex]
  return {
    ...state,
    stageResults: newResults,
    totalElapsedMs,
    totalPenaltiesMs,
    currentStageIndex: nextStageIndex,
    phase: 'transition',
    isTransitioning: true,
    transitionText: nextStage.storyText,
  }
}

export function finishTransition(state: HeistRushGameState): HeistRushGameState {
  return {
    ...state,
    phase: 'playing',
    isTransitioning: false,
    transitionText: '',
  }
}

export function calculateFinalTime(state: HeistRushGameState): number {
  // Total time = sum of stage elapsed times + penalties - gold rush bonuses
  // Gold rush bonus: 1000ms per collected bar (handled by subtracting from penalties)
  let total = state.totalElapsedMs + state.totalPenaltiesMs

  // Find gold rush result and apply bonus
  const goldRushResult = state.stageResults.find((r) => r.stageKey === 'gold-rush')
  if (goldRushResult) {
    // We don't track collected count in StageResult, so this is a placeholder
    // The actual bonus will be calculated in the component
  }

  return Math.max(0, total)
}