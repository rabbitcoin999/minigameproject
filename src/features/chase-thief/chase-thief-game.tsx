'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  GAME_DURATION_MS,
  GRID_COLS,
  GRID_ROWS,
  OBSTACLES,
  PLAYER_MOVE_INTERVAL_MS,
  thiefMoveMsFor,
  tick,
  setDirection,
  startGame,
  createInitialState,
  type ChaseState,
  type Direction,
} from './logic'

// Parsed once at module scope for rendering.
const OBSTACLE_CELL_SET: Set<string> = new Set(
  OBSTACLES.map((o) => `${o.x},${o.y}`)
)
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'

const TICK_MS = 50

// Keyboard → direction. Used with key repeat disabled; movement is handled
// by the simulation while the key is held.
const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  W: 'up',
  S: 'down',
  A: 'left',
  D: 'right',
}

type SaveState = 'saving' | 'saved' | 'error' | 'guest' | null

export function ChaseThiefGame() {
  const [state, setState] = useState<ChaseState>(createInitialState)
  const [best, setBest] = useState<number | null>(null)
  const [saveState, setSaveState] = useState<SaveState>(null)
  const [catchFlash, setCatchFlash] = useState(false)

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const heldDirsRef = useRef<Set<Direction>>(new Set())
  const submittedRef = useRef(false)
  const { player } = useAuth()
  const { startRun, submitScore } = useScoreSubmit()
  const { play } = useSound()

  useEffect(() => {
    if (!player) {
      setBest(null)
      return
    }
    fetch('/api/scores/personal-best?game=chase-thief')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.personalBest) setBest(json.data.personalBest.score)
      })
      .catch(() => {})
  }, [player])

  const stopAll = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    intervalRef.current = null
    heldDirsRef.current.clear()
  }, [])

  useEffect(() => stopAll, [stopAll])

  const startGameCb = useCallback(() => {
    stopAll()
    setState(startGame())
    setSaveState(null)
    setCatchFlash(false)
    submittedRef.current = false
    startRun('chase-thief')
    play('start')

    intervalRef.current = setInterval(() => {
      setState((prev) => {
        if (prev.phase !== 'playing') return prev
        const next = tick(prev, TICK_MS)
        if (next.score > prev.score) {
          play('score')
          setCatchFlash(true)
          setTimeout(() => setCatchFlash(false), 250)
        }
        if (next.phase === 'over') {
          stopAll()
          play('gameOver')
        }
        return next
      })
    }, TICK_MS)
  }, [stopAll, play, startRun])

  // Game-over score submission with a ref guard — exactly one submission per run.
  useEffect(() => {
    if (state.phase === 'over' && !submittedRef.current) {
      submittedRef.current = true
      const finalScore = state.score

      if (player) {
        setSaveState('saving')
        submitScore({
          gameKey: 'chase-thief',
          score: finalScore,
          durationMs: Math.round(GAME_DURATION_MS),
        }).then((result) => {
          if (result.ok) {
            setSaveState('saved')
            setBest((b) => (b === null || finalScore > b ? finalScore : b))
          } else {
            setSaveState('error')
          }
        })
      } else {
        setSaveState('guest')
        setBest((b) => (b === null || finalScore > b ? finalScore : b))
      }
    }
  }, [state.phase, state.score, player, submitScore])

  const applyDirection = useCallback((dir: Direction | null) => {
    setState((prev) => setDirection(prev, dir))
  }, [])

  const pressDir = useCallback(
    (dir: Direction) => {
      if (state.phase !== 'playing') return
      heldDirsRef.current.add(dir)
      applyDirection(dir)
    },
    [state.phase, applyDirection]
  )

  const releaseDir = useCallback(
    (dir: Direction) => {
      if (state.phase !== 'playing') return
      heldDirsRef.current.delete(dir)
      // Fall back to another still-held direction, otherwise stop.
      const remaining = heldDirsRef.current.values().next().value ?? null
      applyDirection(remaining)
    },
    [state.phase, applyDirection]
  )

  // Keyboard: held direction drives movement; arrow keys must not scroll the page.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const dir = KEY_DIRECTIONS[e.key]
      if (!dir) return
      e.preventDefault()
      pressDir(dir)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const dir = KEY_DIRECTIONS[e.key]
      if (!dir) return
      releaseDir(dir)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [pressDir, releaseDir])

  const remainingSeconds = Math.ceil((GAME_DURATION_MS - state.elapsedMs) / 1000)

  const renderCell = (x: number, y: number) => {
    const isObstacle = OBSTACLE_CELL_SET.has(`${x},${y}`)

    if (isObstacle) {
      return (
        <div
          key={`${x},${y}`}
          className="flex items-center justify-center overflow-hidden rounded-md bg-dark-700 leading-none shadow-inner"
          aria-label="Obstacle"
        >
          <span className="text-[0.8em] opacity-60">📦</span>
        </div>
      )
    }
    return (
      <div
        key={`${x},${y}`}
        className="rounded-md bg-dark-900/60"
        aria-label="Floor"
      />
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between">
        <Link href="/games" className="text-sm text-dark-400 hover:text-white">
          ← All games
        </Link>
        <h1 className="text-2xl font-bold text-white">🚔 Chase Thief</h1>
        <div className="text-right text-sm">
          {best !== null ? (
            <span className="text-dark-400">
              Best: <span className="font-bold text-primary-400">{best}</span>
            </span>
          ) : (
            <span className="text-dark-500">No best yet</span>
          )}
        </div>
      </div>

      {/* HUD */}
      <div className="mt-4 flex items-center justify-between rounded-xl border border-dark-800 bg-dark-900 px-5 py-3">
        <span className="text-sm text-dark-400">
          Catches:{' '}
          <span className="text-xl font-bold text-white">{state.score}</span>
          <span
            className={`ml-2 inline-block text-sm font-bold text-green-400 transition-opacity duration-200 ${
              catchFlash ? 'opacity-100' : 'opacity-0'
            }`}
          >
            +1
          </span>
        </span>
        <span className="text-sm text-dark-400">
          Time:{' '}
          <span className="font-mono text-xl font-bold text-red-400">
            {remainingSeconds}s
          </span>
        </span>
      </div>

      {/* Arena */}
      <div className="mt-4 w-full touch-none select-none rounded-xl border border-dark-700 bg-dark-950 p-2">
        <div className="relative" style={{ fontSize: 'min(4.2vw, 2.6rem)' }}>
          <div
            className="grid h-full w-full"
            style={{
              gridTemplateColumns: `repeat(${GRID_COLS}, 1fr)`,
              gridTemplateRows: `repeat(${GRID_ROWS}, 1fr)`,
              aspectRatio: `${GRID_COLS} / ${GRID_ROWS}`,
            }}
          >
            {Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) =>
              renderCell(i % GRID_COLS, Math.floor(i / GRID_COLS))
            )}
          </div>

          {/* Sprites — absolutely positioned over the grid, gliding between cells
              via transform transitions sized to each character's move interval. */}
          <div
            aria-label="You (cop)"
            className="pointer-events-none absolute left-0 top-0 z-10 flex items-center justify-center leading-none"
            style={{
              width: `${100 / GRID_COLS}%`,
              height: `${100 / GRID_ROWS}%`,
              transform: `translate(${state.player.x * 100}%, ${state.player.y * 100}%)`,
              transition: `transform ${PLAYER_MOVE_INTERVAL_MS}ms linear`,
            }}
          >
            <span className="text-[0.95em] drop-shadow-lg">👮</span>
          </div>
          <div
            aria-label="Thief"
            className="pointer-events-none absolute left-0 top-0 z-10 flex items-center justify-center leading-none"
            style={{
              width: `${100 / GRID_COLS}%`,
              height: `${100 / GRID_ROWS}%`,
              transform: `translate(${state.thief.x * 100}%, ${state.thief.y * 100}%)${
                state.justCaught ? ' scale(1.5)' : ''
              }`,
              transition: `transform ${thiefMoveMsFor(state.score)}ms linear`,
            }}
          >
            <span className="text-[0.95em] drop-shadow-lg">🦹</span>
          </div>

          {/* Overlay */}
          {state.phase !== 'playing' && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-dark-950/85 px-4 backdrop-blur-sm">
            {state.phase === 'idle' && (
              <>
                <p className="text-xl font-bold text-white">Catch the thief!</p>
                <p className="mt-2 max-w-sm text-sm text-dark-400">
                  Move with arrow keys / WASD (or the buttons below) and touch the thief
                  to catch them. The thief flees and speeds up with every catch. You
                  have 60 seconds!
                </p>
                <Button onClick={startGameCb} size="lg" className="mt-5">
                  Start Game
                </Button>
              </>
            )}
            {state.phase === 'over' && (
              <>
                <p className="text-xl font-bold text-red-400">Time&apos;s up!</p>
                <p className="mt-2 text-3xl font-bold text-white">
                  {state.score} catches
                </p>
                {saveState === 'saved' && (
                  <p className="mt-1 text-sm text-primary-400">Score saved ✓</p>
                )}
                {saveState === 'error' && (
                  <p className="mt-1 text-sm text-red-400">Failed to save score</p>
                )}
                {saveState === 'guest' && (
                  <p className="mt-1 text-sm text-dark-400">
                    <Link href="/login" className="text-primary-400 hover:text-primary-300">
                      Log in
                    </Link>{' '}
                    to save your score
                  </p>
                )}
                <Button onClick={startGameCb} className="mt-5">
                  Play Again
                </Button>
              </>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Touch controls */}
      <div className="mt-4 flex justify-center sm:hidden">
        <div className="grid grid-cols-3 grid-rows-3 gap-1">
          <div />
          <ControlButton label="↑" onPress={() => pressDir('up')} onRelease={() => releaseDir('up')} />
          <div />
          <ControlButton label="←" onPress={() => pressDir('left')} onRelease={() => releaseDir('left')} />
          <div />
          <ControlButton label="→" onPress={() => pressDir('right')} onRelease={() => releaseDir('right')} />
          <div />
          <ControlButton label="↓" onPress={() => pressDir('down')} onRelease={() => releaseDir('down')} />
          <div />
        </div>
      </div>

      <p className="mt-4 text-center text-sm text-dark-500">
        60 seconds · 1 catch = 1 point · The thief speeds up as you catch more ·
        Movement every {PLAYER_MOVE_INTERVAL_MS}ms while a key is held
      </p>
    </div>
  )
}

function ControlButton({
  label,
  onPress,
  onRelease,
}: {
  label: string
  onPress: () => void
  onRelease: () => void
}) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault()
        onPress()
      }}
      onPointerUp={onRelease}
      onPointerLeave={onRelease}
      onPointerCancel={onRelease}
      className="h-14 w-14 rounded-lg border border-dark-700 bg-dark-800 text-xl text-white active:bg-dark-700"
      aria-label={`Move ${label}`}
    >
      {label}
    </button>
  )
}
