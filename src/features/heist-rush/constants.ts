// Heist Rush constants — pure TypeScript, no React dependencies

import type { StageConfig, MathLockProblem, WireConnectWire, GetawayObstacle } from './types.ts'

// Stage configs
export const STAGE_CONFIGS: StageConfig[] = [
  {
    key: 'math-lock',
    label: 'Infiltrate',
    icon: '🔢',
    storyText: 'Solve the keypad code to enter the bank...',
    estimatedTimeMs: 15_000,
  },
  {
    key: 'wire-connect',
    label: 'Disable Alarm',
    icon: '🔌',
    storyText: 'Cut the right wires to disable the security system...',
    estimatedTimeMs: 12_000,
  },
  {
    key: 'memory-code',
    label: 'Open Vault',
    icon: '🧠',
    storyText: 'Memorize the vault sequence...',
    estimatedTimeMs: 20_000,
  },
  {
    key: 'gold-rush',
    label: 'Collect Gold',
    icon: '💰',
    storyText: 'Grab as much gold as you can before time runs out!',
    estimatedTimeMs: 15_000,
  },
  {
    key: 'getaway',
    label: 'Escape',
    icon: '🚗',
    storyText: 'Escape the police! Dodge the obstacles!',
    estimatedTimeMs: 15_000,
  },
]

// Penalties in milliseconds
export const PENALTIES = {
  mathLockWrong: 3_000,
  wireConnectWrong: 2_000,
  memoryCodeMistake: 4_000,
  getawayHit: 3_000,
} as const

// Stage-specific constants
export const MATH_LOCK_PROBLEMS_PER_STAGE = 5
export const WIRE_CONNECT_PAIRS = 4
export const MEMORY_CODE_SEQUENCE_LENGTH = 4
export const MEMORY_CODE_TOTAL_ROUNDS = 4
export const GOLD_RUSH_DURATION_MS = 12_000
export const GOLD_RUSH_GRID_SIZE = 4
export const GOLD_RUSH_BAR_COUNT = 12
export const GETAWAY_DURATION_MS = 18_000
export const GETAWAY_OBSTACLE_COUNT = 10
export const GETAWAY_LANES = 3
export const GETAWAY_STUN_MS = 800
export const TRANSITION_DURATION_MS = 1_500

// Lane positions for getaway (3 lanes)
export const GETAWAY_LANE_X = [15, 50, 85] // percentage positions
export const GETAWAY_PLAYER_START_LANE = 1 // middle lane
export const GETAWAY_PLAYER_Y = 85 // percentage from top

// Wire colors
export const WIRE_COLORS = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#a855f7', '#ec4899', '#06b6d4', '#f97316'] as const

// Math Lock: Generate random arithmetic problems
export function generateMathProblems(count: number): MathLockProblem[] {
  const problems: MathLockProblem[] = []
  for (let i = 0; i < count; i++) {
    const operator = Math.random() < 0.5 ? '+' : '-'
    let a: number, b: number, answer: number

    if (operator === '+') {
      a = Math.floor(Math.random() * 50) + 10 // 10-59
      b = Math.floor(Math.random() * 50) + 10 // 10-59
      answer = a + b
    } else {
      a = Math.floor(Math.random() * 50) + 20 // 20-69
      b = Math.floor(Math.random() * 20) + 1  // 1-20
      answer = a - b
    }

    problems.push({ a, b, operator, answer })
  }
  return problems
}

// Wire Connect: Generate wire pairs with shuffled colors
export function generateWires(pairCount: number): WireConnectWire[] {
  const colors = [...WIRE_COLORS].slice(0, pairCount)
  const wires: WireConnectWire[] = []

  const leftX = 20
  const rightX = 80
  const spacing = 100 / (pairCount + 1)

  // Create left wires (player clicks these first)
  for (let i = 0; i < pairCount; i++) {
    wires.push({
      id: i,
      color: colors[i],
      leftPos: { x: leftX, y: (i + 1) * spacing },
      rightPos: { x: rightX, y: (i + 1) * spacing },
      connected: false,
    })
  }

  // Shuffle right side positions
  const rightPositions = wires.map((w) => w.rightPos)
  for (let i = rightPositions.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rightPositions[i], rightPositions[j]] = [rightPositions[j], rightPositions[i]]
  }

  wires.forEach((wire, i) => {
    wire.rightPos = rightPositions[i]
  })

  return wires
}

// Memory Code: Generate sequence
export function generateSequence(length: number): number[] {
  return Array.from({ length }, () => Math.floor(Math.random() * 4)) // 0-3 for 4 buttons
}

// Gold Rush: Generate bar positions
export interface GoldBarPosition {
  x: number
  y: number
}

export function generateGoldBarPositions(gridSize: number, count: number): GoldBarPosition[] {
  const positions: GoldBarPosition[] = []
  const cellSize = 100 / gridSize
  const padding = cellSize * 0.15

  // Generate all possible grid positions
  const allPositions: GoldBarPosition[] = []
  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      allPositions.push({
        x: col * cellSize + cellSize / 2,
        y: row * cellSize + cellSize / 2,
      })
    }
  }

  // Shuffle and pick count
  for (let i = allPositions.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[allPositions[i], allPositions[j]] = [allPositions[j], allPositions[i]]
  }

  return allPositions.slice(0, count)
}

// Getaway: Generate obstacles
export function generateObstacles(count: number, lanes: number): GetawayObstacle[] {
  const obstacles: GetawayObstacle[] = []
  const minGap = 15 // minimum gap between obstacles in same lane (%)

  // Start obstacles at the TOP of the screen (y=0) and space them evenly over the game duration
  // At 0.06%/ms for 18000ms = 1080% total travel. Screen is 100% tall.
  // Space starts by ~1000/count so 10 obstacles appear roughly every 1.8s
  const spacing = 1000 / count

  for (let i = 0; i < count; i++) {
    const lane = Math.floor(Math.random() * lanes)
    // Stagger start positions: first at y=0 (top of screen), each subsequent one higher up (negative)
    const baseY = -i * spacing
    const y = baseY + (Math.random() - 0.5) * 5 // small random variation

    obstacles.push({
      id: i,
      lane,
      y,
      width: 25, // % of lane width
      height: 12, // % of screen height
      passed: false,
    })
  }

  return obstacles
}

