'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useSound } from '@/lib/sound/sound-context'
import type { GoldRushState, GoldRushBar } from '../logic'
import {
  createGoldRushState,
  collectGoldBar,
  updateGoldRushTime,
  calculateGoldRushResult,
  GOLD_RUSH_DURATION_MS,
  GOLD_RUSH_GRID_SIZE,
  GOLD_RUSH_BAR_COUNT,
} from '../logic'
import { generateGoldBarPositions } from '../constants'

interface GoldRushProps {
  onComplete: (result: {
    elapsedMs: number
    penaltiesMs: number
    success: boolean
    collectedCount: number
  }) => void
}

export function GoldRush({ onComplete }: GoldRushProps) {
  const { play } = useSound()
  const [state, setState] = useState<GoldRushState>(() =>
    createGoldRushState(GOLD_RUSH_GRID_SIZE, GOLD_RUSH_BAR_COUNT)
  )
  const completedRef = useRef(false)

  // Animation loop — updater stays pure; side effects live in effects below
  useEffect(() => {
    if (state.completed) return
    let raf = 0
    const tick = () => {
      // Date.now() shares the time base with state.startTime
      setState((prev) => updateGoldRushTime(prev, Date.now()))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [state.completed])

  // Completion side effect (guarded so it fires exactly once)
  useEffect(() => {
    if (!state.completed || completedRef.current) return
    completedRef.current = true
    play('levelUp')
    const result = calculateGoldRushResult(state)
    onComplete({ ...result, collectedCount: state.collectedCount })
  }, [state.completed, onComplete, play])

  const handleBarClick = useCallback((barId: number) => {
    setState((prev) => {
      const bar = prev.bars.find((b) => b.id === barId)
      if (!bar || bar.collected) return prev
      play('score')
      return collectGoldBar(prev, barId)
    })
  }, [play])

  const timeLeft = Math.max(0, GOLD_RUSH_DURATION_MS - state.elapsedMs)
  const progress = 1 - timeLeft / GOLD_RUSH_DURATION_MS
  const cellSize = 100 / GOLD_RUSH_GRID_SIZE
  const barSize = cellSize * 0.6

  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] p-4 relative">
      {/* Timer */}
      <div className="w-full max-w-md mb-4">
        <div className="flex justify-between text-sm text-dark-400 mb-2">
          <span>Gold Collected: {state.collectedCount} / {GOLD_RUSH_BAR_COUNT}</span>
          <span className="font-mono text-primary-400">
            {(timeLeft / 1000).toFixed(1)}s
          </span>
        </div>
        <div className="h-3 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-yellow-400 to-orange-500 transition-all duration-100"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Grid */}
      <div
        className="relative border-2 border-dark-600 rounded-lg"
        style={{ width: '320px', height: '320px' }}
        role="grid"
        aria-label="Gold collection grid"
      >
        {state.bars.map((bar) => (
          <button
            key={bar.id}
            onClick={() => handleBarClick(bar.id)}
            onTouchStart={() => handleBarClick(bar.id)}
            disabled={bar.collected}
            className="absolute transition-all duration-200"
            style={{
              left: `${bar.x * 3.2 - barSize / 2}px`,
              top: `${bar.y * 3.2 - barSize / 2}px`,
              width: `${barSize}px`,
              height: `${barSize}px`,
              opacity: bar.collected ? 0 : 1,
              transform: bar.collected ? 'scale(0.5)' : 'scale(1)',
              pointerEvents: bar.collected ? 'none' : 'auto',
            }}
            aria-label={bar.collected ? 'Collected' : 'Gold bar'}
            aria-pressed={bar.collected}
          >
            <div
              className="w-full h-full flex items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
                borderRadius: '12px',
                boxShadow: '0 4px 12px rgba(245, 158, 11, 0.4), inset 0 -2px 4px rgba(0,0,0,0.2)',
                transform: 'rotate(-5deg)',
              }}
            >
              <span className="text-2xl" style={{ transform: 'rotate(5deg)' }}>
                💰
              </span>
            </div>
          </button>
        ))}
      </div>

      {/* Collected counter animation */}
      {state.collectedCount > 0 && (
        <div className="absolute top-20 right-4 text-yellow-300 text-lg font-bold animate-bounce">
          +{state.collectedCount} bars
        </div>
      )}

      {/* Instructions */}
      <p className="text-dark-500 text-sm mt-6 text-center px-4">
        Tap gold bars to collect them! Each bar = 1s time bonus
      </p>
    </div>
  )
}