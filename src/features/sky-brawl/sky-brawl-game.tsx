'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import Link from 'next/link'
import {
  createInitialState,
  formatHp,
  formatScore,
  formatWave,
  getComboMultiplier,
  pauseGame,
  resumeGame,
  startGame,
  tick,
} from './logic'
import type { Enemy, Fighter, GameEvent, GamePhase, GameState, PlayerInput, Projectile } from './types'
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ENEMY_SPAWN_FADE_MS,
  SLASH_ACTIVE_MS,
  SLASH_RANGE,
} from './constants'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import type { SoundId } from '@/lib/sound/sound-types'
import { Button } from '@/components/ui/button'

// ------------------------------------------------------------
// HUD snapshot — React only re-renders when one of these changes
// ------------------------------------------------------------

interface Hud {
  phase: GamePhase
  score: number
  wave: number
  hp: number
  maxHp: number
  combo: number
  kills: number
  bestCombo: number
  enemies: number
}

function toHud(s: GameState): Hud {
  return {
    phase: s.phase,
    score: s.score,
    wave: s.wave,
    hp: s.player.hp,
    maxHp: s.player.maxHp,
    combo: s.combo,
    kills: s.kills,
    bestCombo: s.bestCombo,
    enemies: s.enemies.length + s.spawnQueue.length,
  }
}

function hudEqual(a: Hud, b: Hud): boolean {
  return (
    a.phase === b.phase &&
    a.score === b.score &&
    a.wave === b.wave &&
    a.hp === b.hp &&
    a.maxHp === b.maxHp &&
    a.combo === b.combo &&
    a.kills === b.kills &&
    a.bestCombo === b.bestCombo &&
    a.enemies === b.enemies
  )
}

// ------------------------------------------------------------
// Input
// ------------------------------------------------------------

const JOY_RADIUS_PX = 50
const JOY_DEADZONE = 0.15

interface Joystick {
  active: boolean
  pointerId: number
  clientX0: number
  clientY0: number
  canvasX0: number
  canvasY0: number
  canvasRadius: number
  x: number
  y: number
}

interface TouchState {
  shoot: boolean
  slash: boolean
  joy: Joystick
}

const IDLE_JOY: Joystick = {
  active: false,
  pointerId: -1,
  clientX0: 0,
  clientY0: 0,
  canvasX0: 0,
  canvasY0: 0,
  canvasRadius: JOY_RADIUS_PX,
  x: 0,
  y: 0,
}

function readInput(keys: Set<string>, touch: TouchState): PlayerInput {
  let moveX = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0)
  let moveY = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0)
  const joy = touch.joy
  if (joy.active && Math.hypot(joy.x, joy.y) > JOY_DEADZONE) {
    moveX += joy.x
    moveY += joy.y
  }
  return {
    moveX,
    moveY,
    shoot: keys.has('j') || keys.has(' ') || touch.shoot,
    slash: keys.has('k') || keys.has('x') || touch.slash,
  }
}

const EVENT_SOUNDS: Partial<Record<GameEvent, SoundId>> = {
  shot: 'shoot',
  slash: 'click',
  reflect: 'combo',
  enemyKilled: 'score',
  playerHit: 'error',
  waveClear: 'levelUp',
  gameOver: 'gameOver',
}

// ------------------------------------------------------------
// Rendering (canvas, side view)
// ------------------------------------------------------------

const STARS = Array.from({ length: 70 }, (_, i) => ({
  x: (i * 137.5) % ARENA_WIDTH,
  y: (i * 71.3) % (ARENA_HEIGHT * 0.75),
  r: 0.6 + (i % 3) * 0.5,
}))

const CLOUDS = [
  { x: 60, y: 90, w: 150, speed: 14 },
  { x: 330, y: 200, w: 210, speed: 22 },
  { x: 610, y: 120, w: 170, speed: 17 },
  { x: 200, y: 350, w: 240, speed: 28 },
  { x: 520, y: 420, w: 190, speed: 33 },
  { x: 760, y: 280, w: 130, speed: 20 },
]

const ENEMY_FILL: Record<Enemy['type'], string> = {
  drone: '#ef4444',
  shooter: '#a855f7',
  diver: '#f97316',
}

function drawBackground(ctx: CanvasRenderingContext2D, t: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, ARENA_HEIGHT)
  sky.addColorStop(0, '#0b1026')
  sky.addColorStop(0.5, '#1e1b4b')
  sky.addColorStop(1, '#7c3a5b')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT)

  for (let i = 0; i < STARS.length; i++) {
    const star = STARS[i]
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t / 600 + i)
    ctx.fillStyle = '#e0e7ff'
    ctx.fillRect(star.x, star.y, star.r, star.r)
  }
  ctx.globalAlpha = 1

  ctx.fillStyle = 'rgba(255,255,255,0.07)'
  const span = ARENA_WIDTH + 300
  for (const c of CLOUDS) {
    const x = (((c.x - (t / 1000) * c.speed) % span) + span) % span - 150
    ctx.beginPath()
    ctx.ellipse(x, c.y, c.w / 2, c.w / 7, 0, 0, Math.PI * 2)
    ctx.ellipse(x - c.w / 4, c.y - c.w / 12, c.w / 4, c.w / 8, 0, 0, Math.PI * 2)
    ctx.ellipse(x + c.w / 5, c.y - c.w / 10, c.w / 5, c.w / 9, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawFighter(ctx: CanvasRenderingContext2D, p: Fighter, t: number) {
  ctx.save()
  ctx.translate(p.pos.x, p.pos.y)
  ctx.scale(p.facing, 1)
  if (p.invulnMs > 0 && Math.floor(t / 90) % 2 === 0) ctx.globalAlpha = 0.35

  // thruster flame
  const flame = 8 + Math.sin(t / 40) * 3
  ctx.fillStyle = '#fbbf24'
  ctx.beginPath()
  ctx.moveTo(-13, -3)
  ctx.lineTo(-13 - flame - 4, 0)
  ctx.lineTo(-13, 3)
  ctx.closePath()
  ctx.fill()

  // back wing
  ctx.fillStyle = '#0e7490'
  ctx.beginPath()
  ctx.moveTo(-6, -2)
  ctx.lineTo(-16, -17)
  ctx.lineTo(6, -3)
  ctx.closePath()
  ctx.fill()

  // body
  ctx.fillStyle = '#22d3ee'
  ctx.beginPath()
  ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2)
  ctx.fill()

  // front wing
  ctx.fillStyle = '#67e8f9'
  ctx.beginPath()
  ctx.moveTo(-6, 2)
  ctx.lineTo(-15, 17)
  ctx.lineTo(8, 4)
  ctx.closePath()
  ctx.fill()

  // cockpit
  ctx.fillStyle = '#f8fafc'
  ctx.beginPath()
  ctx.ellipse(5, -2, 5, 4, 0, 0, Math.PI * 2)
  ctx.fill()

  // slash arc (sweeps forward during the active window)
  if (p.slashActiveMs > 0) {
    const progress = 1 - p.slashActiveMs / SLASH_ACTIVE_MS
    const end = -1.2 + 2.4 * Math.min(1, progress * 1.6 + 0.25)
    ctx.globalAlpha = 1
    ctx.lineCap = 'round'
    ctx.strokeStyle = `rgba(165, 243, 252, ${0.95 - progress * 0.5})`
    ctx.lineWidth = 10
    ctx.beginPath()
    ctx.arc(0, 0, SLASH_RANGE - 6, -1.2, end)
    ctx.stroke()
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 - progress * 0.5})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, SLASH_RANGE - 6, -1.2, end)
    ctx.stroke()
  }

  ctx.restore()
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, t: number) {
  const r = e.radius
  const spawning = e.spawnMs > 0
  const fade = spawning ? 1 - e.spawnMs / ENEMY_SPAWN_FADE_MS : 1
  const fill = e.flashMs > 0 ? '#ffffff' : ENEMY_FILL[e.type]

  ctx.save()
  ctx.translate(e.pos.x, e.pos.y)
  ctx.globalAlpha = 0.25 + 0.75 * fade

  if (spawning) {
    ctx.strokeStyle = ENEMY_FILL[e.type]
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, r * (2.2 - 1.2 * fade), 0, Math.PI * 2)
    ctx.stroke()
  }

  if (e.hp < e.maxHp) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)'
    ctx.fillRect(-r, -r - 12, r * 2, 4)
    ctx.fillStyle = '#4ade80'
    ctx.fillRect(-r, -r - 12, r * 2 * Math.max(0, e.hp / e.maxHp), 4)
  }

  if (e.type === 'drone') {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.lineTo(r, 0)
    ctx.lineTo(0, r)
    ctx.lineTo(-r, 0)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#fecaca'
    ctx.lineWidth = 2
    const a = t / 30
    ctx.beginPath()
    ctx.moveTo(-Math.cos(a) * r * 1.2, -r - 2 + Math.sin(a) * 2)
    ctx.lineTo(Math.cos(a) * r * 1.2, -r - 2 - Math.sin(a) * 2)
    ctx.stroke()
  } else if (e.type === 'shooter') {
    ctx.scale(e.facing, 1)
    ctx.fillStyle = '#7e22ce'
    ctx.fillRect(r - 4, -3.5, 13, 7)
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fef08a'
    ctx.beginPath()
    ctx.arc(5, -2, 3.5, 0, Math.PI * 2)
    ctx.fill()
  } else {
    const diving = e.mode === 'dive'
    ctx.rotate(diving ? Math.atan2(e.vel.y, e.vel.x) : Math.PI / 2)
    if (diving) {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.35)'
      ctx.beginPath()
      ctx.moveTo(-r, -r * 0.6)
      ctx.lineTo(-r * 3.2, 0)
      ctx.lineTo(-r, r * 0.6)
      ctx.closePath()
      ctx.fill()
    }
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(r + 4, 0)
    ctx.lineTo(-r, -r * 0.9)
    ctx.lineTo(-r * 0.5, 0)
    ctx.lineTo(-r, r * 0.9)
    ctx.closePath()
    ctx.fill()
  }

  ctx.restore()
}

function drawProjectile(ctx: CanvasRenderingContext2D, p: Projectile) {
  ctx.save()
  if (p.owner === 'player') {
    ctx.fillStyle = p.damage > 1 ? '#fde047' : '#67e8f9'
    ctx.shadowColor = ctx.fillStyle
    ctx.shadowBlur = 8
    ctx.beginPath()
    ctx.ellipse(p.pos.x, p.pos.y, 9, 3.5, Math.atan2(p.vel.y, p.vel.x), 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.fillStyle = '#fb7185'
    ctx.shadowColor = '#f43f5e'
    ctx.shadowBlur = 10
    ctx.beginPath()
    ctx.arc(p.pos.x, p.pos.y, p.radius + 1, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawScene(ctx: CanvasRenderingContext2D, s: GameState, t: number, joy: Joystick) {
  drawBackground(ctx, t)

  for (const pt of s.particles) {
    ctx.globalAlpha = Math.max(0, pt.lifeMs / pt.maxLifeMs)
    ctx.fillStyle = pt.color
    ctx.fillRect(pt.pos.x - pt.size / 2, pt.pos.y - pt.size / 2, pt.size, pt.size)
  }
  ctx.globalAlpha = 1

  for (const proj of s.projectiles) drawProjectile(ctx, proj)
  for (const e of s.enemies) drawEnemy(ctx, e, t)
  if (s.phase !== 'gameOver') drawFighter(ctx, s.player, t)

  if (s.phase === 'waveTransition') {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.fillStyle = '#f8fafc'
    ctx.font = 'bold 38px system-ui, sans-serif'
    ctx.fillText(`WAVE ${s.wave} CLEAR`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 10)
    ctx.fillStyle = '#a5f3fc'
    ctx.font = '16px system-ui, sans-serif'
    ctx.fillText(`+1 HP · next wave in ${(s.waveTransitionMs / 1000).toFixed(1)}s`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 20)
    ctx.restore()
  }

  if (joy.active) {
    ctx.save()
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)'
    ctx.fillStyle = 'rgba(34, 211, 238, 0.12)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(joy.canvasX0, joy.canvasY0, joy.canvasRadius, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(34, 211, 238, 0.65)'
    ctx.beginPath()
    ctx.arc(
      joy.canvasX0 + joy.x * joy.canvasRadius,
      joy.canvasY0 + joy.y * joy.canvasRadius,
      joy.canvasRadius * 0.45,
      0,
      Math.PI * 2,
    )
    ctx.fill()
    ctx.restore()
  }
}

// ------------------------------------------------------------
// Component
// ------------------------------------------------------------

type SaveState = 'saving' | 'saved' | 'error' | 'guest' | null

function HoldButton({
  label,
  className,
  onHold,
}: {
  label: string
  className: string
  onHold: (down: boolean) => void
}) {
  return (
    <button
      type="button"
      className={`h-16 w-16 select-none rounded-full border-2 text-xs font-bold ${className}`}
      onPointerDown={(e) => {
        e.preventDefault()
        onHold(true)
      }}
      onPointerUp={() => onHold(false)}
      onPointerLeave={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  )
}

export function SkyBrawlGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState>(createInitialState(1))
  const hudRef = useRef<Hud>(toHud(stateRef.current))
  const keysRef = useRef<Set<string>>(new Set())
  const touchRef = useRef<TouchState>({ shoot: false, slash: false, joy: IDLE_JOY })
  const submittedRef = useRef(false)

  const [hud, setHud] = useState<Hud>(hudRef.current)
  const [best, setBest] = useState<number | null>(null)
  const [saveState, setSaveState] = useState<SaveState>(null)
  const [isTouch, setIsTouch] = useState(false)

  const { player } = useAuth()
  const { startRun, submitScore } = useScoreSubmit()
  const { play } = useSound()

  const playRef = useRef(play)
  useEffect(() => {
    playRef.current = play
  }, [play])

  useEffect(() => {
    setIsTouch(window.matchMedia('(pointer: coarse)').matches)
  }, [])

  // Personal best
  useEffect(() => {
    if (!player) {
      setBest(null)
      return
    }
    fetch('/api/scores/personal-best?game=sky-brawl')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.personalBest) setBest(json.data.personalBest.score)
      })
      .catch(() => {})
  }, [player])

  // Main loop: simulate (when playing) + draw + push HUD changes into React
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = ARENA_WIDTH * dpr
    canvas.height = ARENA_HEIGHT * dpr

    let raf = 0
    let last = 0
    const frame = (t: number) => {
      const dt = last ? t - last : 16
      last = t

      let s = stateRef.current
      if (s.phase === 'playing' || s.phase === 'waveTransition') {
        s = tick(s, readInput(keysRef.current, touchRef.current), dt)
        stateRef.current = s
        for (const ev of s.events) {
          const sound = EVENT_SOUNDS[ev]
          if (sound) playRef.current(sound)
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawScene(ctx, s, t, touchRef.current.joy)

      const next = toHud(s)
      if (!hudEqual(next, hudRef.current)) {
        hudRef.current = next
        setHud(next)
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // Keyboard + auto-pause when the tab loses focus
  useEffect(() => {
    const isActive = () => {
      const p = stateRef.current.phase
      return p === 'playing' || p === 'waveTransition' || p === 'paused'
    }

    const releaseAll = () => {
      keysRef.current.clear()
      touchRef.current = { shoot: false, slash: false, joy: IDLE_JOY }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (isActive() && (k === ' ' || k.startsWith('arrow'))) e.preventDefault()

      if (k === 'p' || k === 'escape') {
        const cur = stateRef.current
        if (cur.phase === 'paused') {
          stateRef.current = resumeGame(cur)
        } else {
          const next = pauseGame(cur)
          if (next !== cur) {
            stateRef.current = next
            playRef.current('pause')
          }
        }
        return
      }
      keysRef.current.add(k)
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase())
    }

    const onBlur = () => {
      releaseAll()
      stateRef.current = pauseGame(stateRef.current)
    }

    const onVisibility = () => {
      if (document.hidden) onBlur()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Submit the score once per run.
  // The phase gate MUST come from stateRef, not the `hud` mirror: `hud` lags the
  // simulation by one animation frame, so after a restart from the game-over screen
  // `hud.phase` is still 'gameOver' while `stateRef.current` is already the fresh run
  // (score 0, elapsed 0). Gating on `hud` there submits a bogus 0-point score and burns
  // submittedRef, which then blocks the real score of the following run.
  useEffect(() => {
    const finalState = stateRef.current
    if (finalState.phase !== 'gameOver' || submittedRef.current) return
    submittedRef.current = true

    const finalScore = finalState.score
    const durationMs = Math.round(finalState.elapsedMs)

    if (!player) {
      setSaveState('guest')
      setBest((b) => (b === null || finalScore > b ? finalScore : b))
      return
    }

    setSaveState('saving')
    submitScore({ gameKey: 'sky-brawl', score: finalScore, durationMs }).then((result) => {
      if (result.ok) {
        setSaveState('saved')
        setBest((b) => (b === null || finalScore > b ? finalScore : b))
      } else {
        setSaveState('error')
      }
    })
  }, [hud.phase, player, submitScore])

  const handleStart = useCallback(() => {
    const seed = (Math.random() * 0xffffffff) >>> 0
    stateRef.current = startGame(seed)
    submittedRef.current = false
    startRun('sky-brawl')
    setSaveState(null)
    playRef.current('start')
  }, [startRun])

  const handlePause = useCallback(() => {
    const cur = stateRef.current
    const next = pauseGame(cur)
    if (next !== cur) {
      stateRef.current = next
      playRef.current('pause')
    }
  }, [])

  const handleResume = useCallback(() => {
    stateRef.current = resumeGame(stateRef.current)
  }, [])

  // Touch: floating joystick on the left half, hold-buttons on the right
  const joyDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const scale = ARENA_WIDTH / rect.width
    e.currentTarget.setPointerCapture(e.pointerId)
    touchRef.current.joy = {
      active: true,
      pointerId: e.pointerId,
      clientX0: e.clientX,
      clientY0: e.clientY,
      canvasX0: (e.clientX - rect.left) * scale,
      canvasY0: (e.clientY - rect.top) * scale,
      canvasRadius: JOY_RADIUS_PX * scale,
      x: 0,
      y: 0,
    }
  }, [])

  const joyMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const joy = touchRef.current.joy
    if (!joy.active || joy.pointerId !== e.pointerId) return
    const dx = e.clientX - joy.clientX0
    const dy = e.clientY - joy.clientY0
    const len = Math.hypot(dx, dy)
    const k = len > JOY_RADIUS_PX ? JOY_RADIUS_PX / len : 1
    joy.x = (dx * k) / JOY_RADIUS_PX
    joy.y = (dy * k) / JOY_RADIUS_PX
  }, [])

  const joyEnd = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (touchRef.current.joy.pointerId === e.pointerId) touchRef.current.joy = IDLE_JOY
  }, [])

  const setShoot = useCallback((down: boolean) => {
    touchRef.current.shoot = down
  }, [])
  const setSlash = useCallback((down: boolean) => {
    touchRef.current.slash = down
  }, [])

  const inRun = hud.phase === 'playing' || hud.phase === 'waveTransition'
  const mult = getComboMultiplier(hud.combo)

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <Link href="/games" className="text-sm text-dark-400 hover:text-white">
          ← All games
        </Link>
        <h1 className="text-2xl font-bold text-white">🕊️ Sky Brawl</h1>
        <div className="text-right text-sm">
          {best !== null ? (
            <span className="text-dark-400">
              Best: <span className="font-bold text-primary-400">{best.toLocaleString()}</span>
            </span>
          ) : (
            <span className="text-dark-500">No best yet</span>
          )}
        </div>
      </div>

      {/* HUD */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dark-800 bg-dark-900 px-5 py-3">
        <span className="text-sm text-dark-400">
          Score: <span className="text-xl font-bold text-white">{formatScore(hud.score)}</span>
        </span>
        <span className="text-sm text-dark-400">{formatWave(Math.max(1, hud.wave))}</span>
        <span className="text-sm text-dark-400">
          Enemies: <span className="font-bold text-red-400">{hud.enemies}</span>
        </span>
        <span className="text-sm text-dark-400">
          HP: <span className="font-bold text-red-400">{formatHp(hud.hp, hud.maxHp)}</span>
        </span>
        {hud.combo >= 2 && (
          <span className="text-sm font-bold text-amber-400">
            Combo ×{mult} · {hud.combo} kills
          </span>
        )}
      </div>

      {/* Canvas + overlays */}
      <div className="relative mt-4 w-full select-none touch-none">
        <canvas
          ref={canvasRef}
          className="h-auto w-full rounded-xl border border-dark-700 bg-dark-950"
          style={{ aspectRatio: `${ARENA_WIDTH} / ${ARENA_HEIGHT}` }}
          aria-label="Sky Brawl game canvas"
        />

        {isTouch && inRun && (
          <>
            <div
              className="absolute inset-y-0 left-0 w-1/2"
              onPointerDown={joyDown}
              onPointerMove={joyMove}
              onPointerUp={joyEnd}
              onPointerCancel={joyEnd}
            />
            <div className="absolute bottom-3 right-3 flex items-end gap-3">
              <HoldButton
                label="SLASH"
                onHold={setSlash}
                className="border-cyan-400/50 bg-cyan-400/10 text-cyan-200"
              />
              <HoldButton
                label="SHOOT"
                onHold={setShoot}
                className="border-amber-400/50 bg-amber-400/10 text-amber-200"
              />
            </div>
          </>
        )}

        {!inRun && (
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-dark-950/90 p-6 backdrop-blur-sm">
            {hud.phase === 'idle' && (
              <>
                <p className="text-2xl font-bold text-white">Sky Brawl</p>
                <p className="mt-2 max-w-sm text-center text-sm text-dark-400">
                  Dogfight through endless waves of sky raiders. Shoot from range, slash up close — and parry
                  their bullets back at them.
                </p>
                <div className="mt-4 max-w-xs space-y-1 text-left text-sm text-dark-500">
                  <p>
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">WASD</kbd> /{' '}
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">Arrows</kbd> — Fly
                  </p>
                  <p>
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">J</kbd> /{' '}
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">Space</kbd> — Energy shot
                  </p>
                  <p>
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">K</kbd> /{' '}
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">X</kbd> — Slash (lunge, 2 dmg, reflects
                    bullets)
                  </p>
                  <p>
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">P</kbd> /{' '}
                    <kbd className="rounded bg-dark-800 px-1.5 py-0.5">Esc</kbd> — Pause
                  </p>
                  <p>Touch: drag the left side to fly, use the SLASH / SHOOT buttons.</p>
                </div>
                <Button onClick={handleStart} size="lg" className="mt-6">
                  Start Game
                </Button>
              </>
            )}

            {hud.phase === 'paused' && (
              <>
                <p className="text-2xl font-bold text-white">Paused</p>
                <p className="mt-2 text-sm text-dark-400">Click Resume or press P / Esc to continue</p>
                <div className="mt-4 flex gap-3">
                  <Button onClick={handleResume} className="flex-1">
                    ▶ Resume
                  </Button>
                  <Button variant="danger" onClick={handleStart} className="flex-1">
                    ↻ Restart
                  </Button>
                </div>
              </>
            )}

            {hud.phase === 'gameOver' && (
              <>
                <p className="text-2xl font-bold text-red-400">Shot Down!</p>
                <p className="mt-2 text-4xl font-bold text-white">{formatScore(hud.score)}</p>
                <p className="mt-1 text-sm text-dark-400">
                  Reached wave {hud.wave} · {hud.kills} kills · best combo {hud.bestCombo}
                </p>
                {saveState === 'saving' && <p className="mt-2 text-sm text-dark-400">Saving score…</p>}
                {saveState === 'saved' && <p className="mt-2 text-sm text-primary-400">Score saved ✓</p>}
                {saveState === 'error' && <p className="mt-2 text-sm text-red-400">Failed to save score</p>}
                {saveState === 'guest' && (
                  <p className="mt-2 text-sm text-dark-400">
                    <Link href="/login" className="text-primary-400 hover:text-primary-300">
                      Log in
                    </Link>{' '}
                    to save your score
                  </p>
                )}
                <Button onClick={handleStart} size="lg" className="mt-6">
                  Play Again
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {inRun && (
          <Button variant="secondary" onClick={handlePause}>
            ⏸ Pause
          </Button>
        )}
        {(inRun || hud.phase === 'paused') && (
          <Button variant="danger" onClick={handleStart}>
            ↻ Restart
          </Button>
        )}
      </div>

      <p className="mt-4 text-center text-sm text-dark-500">
        WASD/Arrows to fly, J/Space to shoot, K/X to slash. Clear a wave to heal 1 HP — chain kills for up to ×3
        score.
      </p>
    </div>
  )
}
