'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { EmergencyLandingViewportHandle, HudSnapshot, ViewMode } from './emergency-landing-viewport'
import { crashReason, ratingFor, RUNWAY_START_M } from './logic'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'

const EmergencyLandingViewport = dynamic(
  () => import('./emergency-landing-viewport').then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div
        className="w-full rounded-xl border border-dark-700 bg-dark-950 animate-pulse"
        style={{ aspectRatio: '4 / 3' }}
        aria-hidden="true"
      />
    ),
  }
)

type Phase = 'idle' | 'running' | 'paused' | 'over'

const HOLD_KEYS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
  arrowup: 'up',
  w: 'up',
  arrowdown: 'down',
  s: 'down',
}

export function EmergencyLandingGame() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [hud, setHud] = useState<HudSnapshot | null>(null)
  const [final, setFinal] = useState<HudSnapshot | null>(null)
  const [best, setBest] = useState<number | null>(null)
  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'error' | 'guest' | null>(null)
  const viewportRef = useRef<EmergencyLandingViewportHandle | null>(null)
  const startTimeRef = useRef<number>(0)
  const elapsedRef = useRef<number>(0)
  const submittedRef = useRef(false)
  const phaseRef = useRef<Phase>('idle')
  const engineFirePlayedRef = useRef<boolean>(false)
  const hudRef = useRef<HudSnapshot | null>(null)
  const { player } = useAuth()
  const { startRun, submitScore } = useScoreSubmit()
  const { play } = useSound()

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  // Play engine fire after 10 seconds of real-time flying.
  useEffect(() => {
    if (phase !== 'running') return
    const start = startTimeRef.current
    const tick = () => {
      if (phase !== 'running') return
      const elapsed = Date.now() - start
      if (elapsed >= 10_000 && !engineFirePlayedRef.current) {
        engineFirePlayedRef.current = true
        play('engineFire')
      } else if (elapsed < 10_000) {
        requestAnimationFrame(tick)
      }
    }
    requestAnimationFrame(tick)
  }, [phase, play])

  // Play touchdown when the HUD phase leaves 'flying'.
  useEffect(() => {
    if (hud?.phase === 'flying' && hudRef.current?.phase !== 'flying') {
      play('touchdown')
    }
    hudRef.current = hud
  }, [hud, play])

  // Load personal best
  useEffect(() => {
    if (!player) {
      setBest(null)
      return
    }
    fetch('/api/scores/personal-best?game=emergency-landing')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.personalBest) setBest(json.data.personalBest.score)
      })
      .catch(() => {})
  }, [player])

  const startGame = useCallback(() => {
    setHud(null)
    setFinal(null)
    setSaveState(null)
    setPhase('running')
    submittedRef.current = false
    startTimeRef.current = Date.now()
    elapsedRef.current = 0
    engineFirePlayedRef.current = false
    hudRef.current = null
    startRun('emergency-landing')
    play('start')
    viewportRef.current?.start()
  }, [play, startRun])

  const pauseGame = useCallback(() => {
    if (phaseRef.current === 'running') {
      viewportRef.current?.pause()
      setPhase('paused')
    }
  }, [])

  const resumeGame = useCallback(() => {
    if (phaseRef.current === 'paused') {
      viewportRef.current?.resume()
      setPhase('running')
    }
  }, [])

  const handleHud = useCallback((update: HudSnapshot) => {
    setHud(update)
  }, [])

  const handleGameOver = useCallback(
    (summary: HudSnapshot) => {
      elapsedRef.current = Date.now() - startTimeRef.current
      setFinal(summary)
      if (summary.outcome === 'landed') {
        play('score')
      } else {
        play('crashExplosion')
        play('gameOver')
      }
      setPhase('over')
    },
    [play]
  )

  const handleAutoPause = useCallback(() => {
    setPhase('paused')
  }, [])

  // Camera view (chase / cockpit) — toggled with the HUD button or the V key.
  const [view, setView] = useState<ViewMode>('chase')
  const toggleView = useCallback(() => {
    setView((v) => {
      const next: ViewMode = v === 'chase' ? 'cockpit' : 'chase'
      viewportRef.current?.setView(next)
      return next
    })
  }, [])

  // Submit the score exactly once when the run is truly over
  // (after the taxi/crash animation, per the summary emitted by the viewport).
  useEffect(() => {
    if (phase !== 'over' || submittedRef.current) return
    if (!final) return
    submittedRef.current = true
    const score = final.score
    if (player) {
      setSaveState('saving')
      submitScore({
        gameKey: 'emergency-landing',
        score,
        durationMs: Math.round(elapsedRef.current),
      }).then((result) => {
        if (result.ok) {
          setSaveState('saved')
          setBest((b) => (b === null || score > b ? score : b))
        } else {
          setSaveState('error')
        }
      })
    } else {
      setSaveState('guest')
      setBest((b) => (b === null || score > b ? score : b))
    }
  }, [phase, final, player, submitScore])

  // Keyboard controls — held inputs (keydown press / keyup release)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (key === 'p' || key === 'escape') {
        e.preventDefault()
        pauseGame()
        return
      }
      if (key === 'v') {
        e.preventDefault()
        toggleView()
        return
      }
      const axis = HOLD_KEYS[key]
      if (!axis) return
      e.preventDefault()
      viewportRef.current?.input(axis, true)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const axis = HOLD_KEYS[e.key.toLowerCase()]
      if (!axis) return
      viewportRef.current?.input(axis, false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [pauseGame])

  // Touch controls: hold buttons
  const hold = useCallback((axis: 'left' | 'right' | 'up' | 'down', pressed: boolean) => {
    viewportRef.current?.input(axis, pressed)
  }, [])

  const flying = hud?.phase === 'flying'
  const distanceToThreshold = hud ? Math.max(0, RUNWAY_START_M - hud.z) : 0
  const offset = hud?.x ?? 0
  // Alignment meter: -1 (far left) .. +1 (far right), ±15 m = edge of runway
  const align = Math.max(-1, Math.min(1, offset / 15))
  const flareHint = flying && hud.y < 14 && hud.y > 0 && hud.vspeed <= -4.5
  const landed = final?.outcome === 'landed'

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between">
        <Link href="/games" className="text-sm text-dark-400 hover:text-white">
          ← All games
        </Link>
        <h1 className="text-2xl font-bold text-white">✈️ Emergency Landing</h1>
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
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-dark-800 bg-dark-900 px-5 py-3 sm:grid-cols-4">
        <div className="text-sm text-dark-400">
          Altitude
          <div className="text-xl font-bold text-white">
            {hud ? Math.max(0, hud.y).toFixed(0) : '100'} m
          </div>
        </div>
        <div className="text-sm text-dark-400">
          Descent
          <div className="text-xl font-bold text-white">
            {hud ? Math.abs(hud.vspeed).toFixed(1) : '5.5'} m/s
          </div>
        </div>
        <div className="text-sm text-dark-400">
          To runway
          <div className="text-xl font-bold text-white">
            {flying || !hud ? `${(distanceToThreshold / 1000).toFixed(2)} km` : '—'}
          </div>
        </div>
        <div className="text-sm text-dark-400">
          Wind
          <div className="text-xl font-bold text-white">
            {hud && Math.abs(hud.windX) >= 0.3
              ? `${Math.abs(hud.windX).toFixed(1)} m/s ${hud.windX > 0 ? '→' : '←'}`
              : 'calm'}
          </div>
        </div>
      </div>

      {/* Centerline alignment meter */}
      <div className="mt-2 px-2">
        <div className="relative h-3 rounded-full border border-dark-700 bg-dark-950">
          <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-primary-500" />
          <div
            className="absolute top-1/2 h-5 w-1.5 -translate-y-1/2 rounded-full bg-white transition-[left] duration-100"
            style={{ left: `calc(${50 + align * 45}% - 3px)` }}
          />
        </div>
        <p className="mt-1 text-center text-xs text-dark-500">
          {Math.abs(offset) < 2
            ? 'On centerline ✓'
            : `Centerline ${Math.abs(offset).toFixed(0)} m ${offset > 0 ? 'right' : 'left'}`}
        </p>
      </div>

      {/* Viewport */}
      <div className="relative mt-3 w-full touch-none select-none">
        <EmergencyLandingViewport
          handleRef={viewportRef}
          onHud={handleHud}
          onGameOver={handleGameOver}
          onAutoPause={handleAutoPause}
        />

        {/* Flare hint */}
        {flareHint && (
          <div className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2 rounded-lg bg-amber-500/90 px-4 py-1.5 text-sm font-bold text-dark-950 shadow-lg">
            FLARE! Hold ↑
          </div>
        )}

        {/* Engine-fire alerts */}
        {hud?.engineFire && phase === 'running' && (
          <div
            className={`pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-lg px-4 py-1.5 text-sm font-bold shadow-lg ${
              hud.engineFire === 'both'
                ? 'animate-pulse bg-red-600/95 text-white'
                : 'bg-red-500/90 text-white'
            }`}
          >
            {hud.engineFire === 'both'
              ? '🔥 BOTH ENGINES ON FIRE — BRACE!'
              : '🔥 ENGINE FIRE — LEFT WING'}
          </div>
        )}

        {/* Overlay */}
        {phase !== 'running' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-dark-950/85 px-6 text-center backdrop-blur-sm">
            {phase === 'idle' && (
              <>
                <p className="text-xl font-bold text-white">Emergency Landing</p>
                <p className="mt-2 max-w-sm text-sm text-dark-400">
                  Fly the final approach through gusting crosswinds and set it down as close to
                  the runway centerline as you can — then flare gently. Every run is one landing.
                </p>
                <div className="mt-4 text-sm text-dark-500 space-y-1">
                  <p>← / → (A/D) — Steer against the wind</p>
                  <p>↑ / ↓ (W/S) — Pitch: climb or descend</p>
                  <p>P / Esc — Pause</p>
                </div>
                <Button onClick={startGame} size="lg" className="mt-5">
                  Start Approach
                </Button>
              </>
            )}
            {phase === 'paused' && (
              <>
                <p className="text-xl font-bold text-white">Paused</p>
                <Button onClick={resumeGame} className="mt-4">
                  Resume
                </Button>
              </>
            )}
            {phase === 'over' && final && (
              <>
                <p
                  className={`text-xl font-bold ${
                    landed ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {landed ? ratingFor(final.score) : 'CRASHED'}
                </p>
                <p className="mt-2 text-4xl font-bold text-white">{final.score}</p>
                {landed && final.touchdownOffset !== null && (
                  <p className="mt-1 text-sm text-dark-400">
                    Touchdown {final.touchdownOffset.toFixed(1)} m from centerline
                    {final.touchdownRate !== null && (
                      <> · descent {Math.abs(final.touchdownRate).toFixed(1)} m/s</>
                    )}
                  </p>
                )}
                {!landed && final.crashKind && (
                  <p className="mt-2 max-w-xs text-sm text-red-300">{crashReason(final.crashKind)}</p>
                )}
                {saveState === 'saving' && (
                  <p className="mt-2 text-sm text-dark-400">Saving score…</p>
                )}
                {saveState === 'saved' && (
                  <p className="mt-2 text-sm text-primary-400">Score saved ✓</p>
                )}
                {saveState === 'error' && (
                  <p className="mt-2 text-sm text-red-400">Failed to save score</p>
                )}
                {saveState === 'guest' && (
                  <p className="mt-2 text-sm text-dark-400">
                    <Link href="/login" className="text-primary-400 hover:text-primary-300">
                      Log in
                    </Link>{' '}
                    to save your score
                  </p>
                )}
                <Button onClick={startGame} className="mt-5">
                  Fly Again
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Pause/Restart controls */}
      <div className="mt-4 flex justify-center gap-3">
        {phase === 'running' && (
          <Button variant="secondary" onClick={pauseGame}>
            ⏸ Pause
          </Button>
        )}
        {phase === 'paused' && <Button onClick={resumeGame}>▶ Resume</Button>}
        {(phase === 'running' || phase === 'paused') && (
          <Button variant="danger" onClick={startGame}>
            ↻ Restart
          </Button>
        )}
      </div>

      {/* Mobile on-screen controls (hold) */}
      <div className="mx-auto mt-6 grid max-w-56 grid-cols-4 gap-2 sm:hidden">
        {(['left', 'up', 'down', 'right'] as const).map((axis) => (
          <Button
            key={axis}
            variant="secondary"
            disabled={phase !== 'running'}
            aria-label={`Hold ${axis}`}
            onPointerDown={(e) => {
              e.preventDefault()
              hold(axis, true)
            }}
            onPointerUp={() => hold(axis, false)}
            onPointerLeave={() => hold(axis, false)}
            onPointerCancel={() => hold(axis, false)}
          >
            {axis === 'left' ? '◀' : axis === 'right' ? '▶' : axis === 'up' ? '▲' : '▼'}
          </Button>
        ))}
      </div>

      <p className="mt-4 text-center text-sm text-dark-500">
        Hold ←/→ to fight the crosswind, ↑ to flare just before touchdown for a smoother —
        and higher-scoring — landing.
      </p>
    </div>
  )
}
