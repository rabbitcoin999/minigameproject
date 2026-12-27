import type { GameKey, Difficulty } from '@/types/game'

export interface GameConfig {
  key: GameKey
  name: string
  description: string
  icon: string
  color: string
  gradient: string
  path: string
  scoreLabel: string
  scoreUnit: string
  lowerIsBetter: boolean
  hasDifficulty: boolean
  hasMode?: boolean
  modes?: readonly string[]
  /** Game records both score and completion time — leaderboard can rank by either */
  hasTimeRanking?: boolean
}

export const GAMES: GameConfig[] = [
  {
    key: 'snake',
    name: 'Snake',
    description: 'Classic snake game — eat food, grow longer, avoid hitting walls and yourself.',
    icon: '🐍',
    color: '#22c55e',
    gradient: 'from-green-500 to-emerald-600',
    path: '/games/snake',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: '2048',
    name: '2048',
    description: 'Slide and merge numbered tiles to reach the legendary 2048 tile.',
    icon: '🔢',
    color: '#f59e0b',
    gradient: 'from-amber-500 to-orange-600',
    path: '/games/2048',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'memory',
    name: 'Memory Game',
    description: 'Flip cards and find all matching pairs as fast as you can.',
    icon: '🃏',
    color: '#8b5cf6',
    gradient: 'from-violet-500 to-purple-600',
    path: '/games/memory',
    scoreLabel: 'Time',
    scoreUnit: 's',
    lowerIsBetter: true,
    hasDifficulty: true,
  },
  {
    key: 'reaction',
    name: 'Reaction Test',
    description: 'Test your reflexes — click the moment the screen turns green.',
    icon: '⚡',
    color: '#ef4444',
    gradient: 'from-red-500 to-rose-600',
    path: '/games/reaction',
    scoreLabel: 'Reaction',
    scoreUnit: 'ms',
    lowerIsBetter: true,
    hasDifficulty: false,
  },
  {
    key: 'whack-a-mole',
    name: 'Whack-a-Mole',
    description: 'Bop moles as they pop up in a frantic 30-second frenzy.',
    icon: '🔨',
    color: '#ec4899',
    gradient: 'from-pink-500 to-rose-600',
    path: '/games/whack-a-mole',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'runner',
    name: 'Neon Runner',
    description: 'Dash down an endless neon track — dodge obstacles and jump barriers at full speed.',
    icon: '🏃',
    color: '#06b6d4',
    gradient: 'from-cyan-500 to-blue-600',
    path: '/games/runner',
    scoreLabel: 'Distance',
    scoreUnit: 'm',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'brick-blast',
    name: 'Brick Blast',
    description: 'Classic Breakout-style game — bounce the ball to destroy all bricks!',
    icon: '🧱',
    color: '#f59e0b',
    gradient: 'from-amber-500 to-orange-600',
    path: '/games/brick-blast',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'racing',
    name: 'Apex Racing',
    description: '3D circuit racing against three AI drivers — drift, boost and chase the fastest lap.',
    icon: '🏎️',
    color: '#ef4444',
    gradient: 'from-red-500 to-orange-600',
    path: '/games/racing',
    scoreLabel: 'Best Lap',
    scoreUnit: '',
    lowerIsBetter: true,
    hasDifficulty: false,
  },
  {
    key: 'tank-fight',
    name: 'Tank Fight',
    description: 'Top-down arcade tank battle — survive waves of enemy tanks!',
    icon: '🚀',
    color: '#22c55e',
    gradient: 'from-green-500 to-emerald-600',
    path: '/games/tank-fight',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'tone-drop',
    name: 'Tone Drop',
    description: '6-lane rhythm game — tap notes in time with the beat!',
    icon: '🎵',
    color: '#a855f7',
    gradient: 'from-purple-500 to-violet-600',
    path: '/games/tone-drop',
    scoreLabel: 'Score',
    scoreUnit: '',
    lowerIsBetter: false,
    hasDifficulty: true,
    hasMode: true,
    modes: ['quick', 'standard'] as const,
  },
  {
    key: 'heist-rush',
    name: 'Heist Rush',
    description: 'Story-based bank heist — complete 5 mini-game stages as fast as you can!',
    icon: '🏦',
    color: '#f97316',
    gradient: 'from-orange-500 to-red-600',
    path: '/games/heist-rush',
    scoreLabel: 'Time',
    scoreUnit: 's',
    lowerIsBetter: true,
    hasDifficulty: false,
  },
  {
    key: 'sky-brawl',
    name: 'Sky Brawl',
    description: '2D aerial dogfight — shoot, slash and parry your way through endless waves of sky raiders!',
    icon: '🕊️',
    color: '#06b6d4',
    gradient: 'from-sky-500 to-indigo-600',
    path: '/games/sky-brawl',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'chase-thief',
    name: 'Chase Thief',
    description: 'You are the cop — chase the fleeing thief through the obstacles and catch them as many times as you can in 60 seconds!',
    icon: '🚔',
    color: '#3b82f6',
    gradient: 'from-blue-500 to-indigo-600',
    path: '/games/chase-thief',
    scoreLabel: 'Catches',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'emergency-landing',
    name: 'Emergency Landing',
    description: 'Fly the final approach through gusting crosswinds and touch down on the runway centerline — one landing is all you get!',
    icon: '✈️',
    color: '#38bdf8',
    gradient: 'from-sky-400 to-blue-600',
    path: '/games/emergency-landing',
    scoreLabel: 'Landing',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
  },
  {
    key: 'stunt-plane',
    name: 'Stunt Plane Challenge',
    description: 'Fly through rings, perform barrel rolls, loops and dives — rack up combo points in this 3D stunt flying challenge!',
    icon: '🛩️',
    color: '#f97316',
    gradient: 'from-orange-500 to-amber-600',
    path: '/games/stunt-plane',
    scoreLabel: 'Score',
    scoreUnit: 'pts',
    lowerIsBetter: false,
    hasDifficulty: false,
    hasTimeRanking: true,
  },
]

export const GAME_KEYS: GameKey[] = GAMES.map((g) => g.key)

export function getGameConfig(key: GameKey): GameConfig {
  const game = GAMES.find((g) => g.key === key)
  if (!game) {
    throw new Error(`Unknown game: ${key}`)
  }
  return game
}

export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard']

export function isValidDifficulty(d: string): d is Difficulty {
  return DIFFICULTIES.includes(d as Difficulty)
}
