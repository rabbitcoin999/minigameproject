'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useSound } from '@/lib/sound/sound-context'
import type { GetawayStateLogic, GetawayObstacle } from '../logic'
import {
  createGetawayState,
  movePlayer,
  updateGetaway,
  calculateGetawayResult,
  GETAWAY_DURATION_MS,
  GETAWAY_OBSTACLE_COUNT,
  GETAWAY_LANES,
  GETAWAY_LANE_X,
  GETAWAY_PLAYER_Y,
} from '../logic'
import { generateObstacles } from '../constants'
import { PENALTIES } from '../constants'

interface GetawayProps {
  onComplete: (result: {
    elapsedMs: number
    penaltiesMs: number
    success: boolean
    hitCount: number
  }) => void
}

export function Getaway({ onComplete }: GetawayProps) {
  const { play } = useSound()
  const [state, setState] = useState<GetawayStateLogic | null>(null)
  const [showHit, setShowHit] = useState(false)
  const completedRef = useRef(false)
  const prevHitCountRef = useRef(0)
  const hitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Initialize obstacles
  useEffect(() => {
    const obstacles = generateObstacles(GETAWAY_OBSTACLE_COUNT, GETAWAY_LANES)
    setState(createGetawayState(obstacles))
  }, [])

  // Animation loop — updater stays pure; side effects live in effects below
  useEffect(() => {
    if (!state || state.completed) return
    let raf = 0
    let lastTime = 0
    const tick = () => {
      const deltaMs = lastTime ? Date.now() - lastTime : 0
      lastTime = Date.now()
      // Date.now() shares the time base with state.startTime
      setState((prev) => (prev && !prev.completed ? updateGetaway(prev, Date.now(), deltaMs) : prev))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [state?.completed, state !== null])

  // Hit feedback side effect
  useEffect(() => {
    if (!state) return
    if (state.hitCount > prevHitCountRef.current) {
      prevHitCountRef.current = state.hitCount
      play('error')
      setShowHit(true)
      if (hitTimeoutRef.current) clearTimeout(hitTimeoutRef.current)
      hitTimeoutRef.current = setTimeout(() => setShowHit(false), 500)
    }
  }, [state?.hitCount, play])

  // Completion side effect (guarded so it fires exactly once)
  useEffect(() => {
    if (!state || !state.completed || completedRef.current) return
    completedRef.current = true
    play('levelUp')
    const result = calculateGetawayResult(state)
    onComplete({ ...result, hitCount: state.hitCount })
  }, [state?.completed, play, onComplete])

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!state || state.completed) return

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault()
        setState((prev) => (prev ? movePlayer(prev, -1, Date.now()) : prev))
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault()
        setState((prev) => (prev ? movePlayer(prev, 1, Date.now()) : prev))
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [state])

  if (!state) return null

  const timeLeft = Math.max(0, GETAWAY_DURATION_MS - state.elapsedMs)
  const progress = 1 - timeLeft / GETAWAY_DURATION_MS
  const laneWidth = 100 / GETAWAY_LANES
  const playerX = GETAWAY_LANE_X[state.playerLane]
  const isStunned = Date.now() < state.stunnedUntil

  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] p-4 relative">
      {/* Timer & Stats */}
      <div className="w-full max-w-md mb-4">
        <div className="flex justify-between text-sm text-dark-400 mb-2">
          <span>Hits: {state.hitCount}</span>
          <span className="font-mono text-primary-400">
            {(timeLeft / 1000).toFixed(1)}s
          </span>
        </div>
        <div className="h-3 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-red-500 to-orange-500 transition-all duration-100"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Game Area */}
      <div
        className="relative border-2 border-dark-600 rounded-lg overflow-hidden"
        style={{ width: '320px', height: '480px' }}
        role="region"
        aria-label="Getaway driving game"
        tabIndex={0}
      >
        {/* Road lanes */}
        <div className="absolute inset-0" style={{ background: '#1a1a2e' }}>
          {/* Lane dividers */}
          {[1, 2].map((i) => (
            <div
              key={i}
              className="absolute top-0 bottom-0"
              style={{
                left: `${(i / GETAWAY_LANES) * 100}%`,
                borderLeft: '2px dashed #333',
                pointerEvents: 'none',
              }}
            />
          ))}

          {/* Obstacles */}
          {state.obstacles.map((obs) => {
            if (obs.passed || obs.y > 100) return null
            return (
              <div
                key={obs.id}
                className="absolute"
                style={{
                  left: `${GETAWAY_LANE_X[obs.lane] - obs.width / 2}%`,
                  top: `${obs.y - obs.height / 2}%`,
                  width: `${obs.width}%`,
                  height: `${obs.height}%`,
                  background: 'linear-gradient(180deg, #ef4444 0%, #dc2626 100%)',
                  border: '3px solid #fca5a5',
                  borderRadius: '6px',
                  boxShadow: '0 0 20px rgba(239, 68, 68, 0.8), 0 4px 12px rgba(0,0,0,0.5)',
                  zIndex: 5,
                }}
              >
                <div className="absolute inset-0 flex items-center justify-center text-white text-sm font-bold" style={{
                  background: 'rgba(220, 38, 38, 0.3)',
                  textShadow: '0 0 4px #fff',
                }}>
                  🚧
                </div>
              </div>
            )
          })}

          {/* Player Car */}
          <div
            className="absolute transition-all duration-150 ease-out"
            style={{
              left: `${playerX - 12}%`,
              top: `${GETAWAY_PLAYER_Y - 8}%`,
              width: '24%',
              height: '16%',
              transform: isStunned ? 'rotate(5deg)' : 'none',
              filter: isStunned ? 'brightness(1.5) saturate(2) hue-rotate(20deg)' : 'none',
              zIndex: 10,
            }}
            role="img"
            aria-label={isStunned ? 'Car (stunned)' : 'Your car'}
          >
            <div
              className="w-full h-full flex flex-col items-center justify-center"
              style={{
                background: 'linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%)',
                borderRadius: '8px',
                border: '2px solid #1e3a8a',
                boxShadow: '0 4px 16px rgba(59, 130, 246, 0.4), inset 0 -2px 4px rgba(0,0,0,0.3)',
              }}
            >
              <div className="w-4 h-2 bg-blue-100 rounded-t" />
              <div className="flex gap-1 px-1">
                <div className="w-2 h-2 bg-yellow-300 rounded" />
                <div className="w-2 h-2 bg-yellow-300 rounded" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hit Feedback */}
      {showHit && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-red-400 text-xl font-bold animate-pulse pointer-events-none">
          +{PENALTIES.getawayHit / 1000}s
        </div>
      )}

      {/* Stunned indicator */}
      {isStunned && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 text-red-400 text-lg font-bold animate-pulse pointer-events-none">
          STUNNED
        </div>
      )}

      {/* Mobile Controls */}
      <div className="flex gap-4 mt-6" role="group" aria-label="Drive controls">
        <button
          onClick={() => setState((prev) => (prev ? movePlayer(prev, -1, Date.now()) : prev))}
          onTouchStart={() => setState((prev) => (prev ? movePlayer(prev, -1, Date.now()) : prev))}
          disabled={state.completed}
          className="w-20 h-20 rounded-xl bg-dark-800 border-2 border-dark-600 text-3xl text-white active:bg-primary-600 active:border-primary-500 transition-colors"
          aria-label="Move left"
        >
          ←
        </button>
        <button
          onClick={() => setState((prev) => (prev ? movePlayer(prev, 1, Date.now()) : prev))}
          onTouchStart={() => setState((prev) => (prev ? movePlayer(prev, 1, Date.now()) : prev))}
          disabled={state.completed}
          className="w-20 h-20 rounded-xl bg-dark-800 border-2 border-dark-600 text-3xl text-white active:bg-primary-600 active:border-primary-500 transition-colors"
          aria-label="Move right"
        >
          →
        </button>
      </div>

      {/* Instructions */}
      <p className="text-dark-500 text-sm mt-4 text-center px-4">
        Use ← → or A/D to dodge obstacles. Hits = 3s penalty.
      </p>
    </div>
  )
}