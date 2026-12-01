'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'
import type { MemoryCodeState } from '../logic'
import {
  createMemoryCodeState,
  advanceMemoryCodeShow,
  handleMemoryCodeInput,
  calculateMemoryCodeResult,
  MEMORY_CODE_SEQUENCE_LENGTH,
  MEMORY_CODE_TOTAL_ROUNDS,
} from '../logic'
import { PENALTIES } from '../constants'

interface MemoryCodeProps {
  onComplete: (result: { elapsedMs: number; penaltiesMs: number; success: boolean }) => void
}

const BUTTON_COLORS = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b'] as const
const BUTTON_LABELS = ['1', '2', '3', '4'] as const

export function MemoryCode({ onComplete }: MemoryCodeProps) {
  const { play } = useSound()
  const [state, setState] = useState<MemoryCodeState>(() => createMemoryCodeState())
  const [showPenalty, setShowPenalty] = useState(false)
  const showTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const penaltyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const completedRef = useRef(false)

  // Handle sequence display
  useEffect(() => {
    if (state.showing) {
      showTimeoutRef.current = setTimeout(() => {
        setState((prev) => advanceMemoryCodeShow(prev))
      }, 600)
    }
    return () => {
      if (showTimeoutRef.current) clearTimeout(showTimeoutRef.current)
    }
  }, [state.showing, state.showIndex])

  const handleButtonPress = useCallback(
    (index: number) => {
      if (state.showing || state.completed) return

      setState((prev) => {
        const newState = handleMemoryCodeInput(prev, index)

        if (newState.wrongAttempts > prev.wrongAttempts) {
          play('error')
          setShowPenalty(true)
          if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
          penaltyTimeoutRef.current = setTimeout(() => setShowPenalty(false), 1000)
        } else if (newState.completed) {
          play('levelUp')
        } else if (newState.showing) {
          // Round complete, new sequence showing
        } else {
          play('click')
        }
        return newState
      })
    },
    [play, state.showing, state.completed]
  )

  const handleAutoComplete = useCallback(() => {
    if (state.completed && !completedRef.current) {
      completedRef.current = true
      const result = calculateMemoryCodeResult(state)
      onComplete(result)
    }
  }, [state.completed, onComplete])

  useEffect(() => {
    handleAutoComplete()
  }, [handleAutoComplete])

  useEffect(() => {
    return () => {
      if (showTimeoutRef.current) clearTimeout(showTimeoutRef.current)
      if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
    }
  }, [])

  const progress = state.round / MEMORY_CODE_TOTAL_ROUNDS
  const currentButton = state.showing ? state.sequence[state.showIndex] : null
  const isPlayerTurn = !state.showing && !state.completed

  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] p-4 relative">
      {/* Progress */}
      <div className="w-full max-w-md mb-6">
        <div className="flex justify-between text-sm text-dark-400 mb-2">
          <span>Round: {state.round} / {MEMORY_CODE_TOTAL_ROUNDS}</span>
          <span>Sequence: {MEMORY_CODE_SEQUENCE_LENGTH} items</span>
          <span>Mistakes: {state.wrongAttempts}</span>
        </div>
        <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-primary-500 transition-all duration-300"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Status Text */}
      <div className="mb-6 text-center">
        {state.showing ? (
          <p className="text-lg text-primary-400 animate-pulse">Watch the sequence...</p>
        ) : state.completed ? (
          <p className="text-lg text-green-400">Vault opened!</p>
        ) : (
          <p className="text-lg text-white">Your turn — repeat the sequence</p>
        )}
      </div>

      {/* Button Grid */}
      <div
        className="grid grid-cols-2 gap-4 max-w-sm mb-6"
        role="group"
        aria-label="Memory code buttons"
      >
        {BUTTON_COLORS.map((color, index) => (
          <Button
            key={index}
            onClick={() => handleButtonPress(index)}
            onTouchStart={() => handleButtonPress(index)}
            variant={state.showing && currentButton === index ? 'primary' : 'secondary'}
            className="h-24 w-24 text-3xl font-bold"
            style={{
              backgroundColor: state.showing && currentButton === index ? color : undefined,
              borderColor: state.showing && currentButton === index ? color : undefined,
              color: state.showing && currentButton === index ? '#fff' : undefined,
              boxShadow:
                state.showing && currentButton === index
                  ? `0 0 20px ${color}`
                  : isPlayerTurn
                  ? '0 0 0 1px #333'
                  : 'none',
              transition: 'all 0.1s ease',
              opacity: state.showing && currentButton !== index ? 0.4 : 1,
            }}
            disabled={state.showing || state.completed}
            aria-label={`Button ${BUTTON_LABELS[index]}`}
            aria-pressed={state.showing && currentButton === index}
          >
            {BUTTON_LABELS[index]}
          </Button>
        ))}
      </div>

      {/* Sequence Display (during player turn) */}
      {!state.showing && !state.completed && state.playerInput.length > 0 && (
        <div className="mb-4 flex justify-center gap-2">
          {state.playerInput.map((btn, i) => (
            <div
              key={i}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-xl font-bold"
              style={{
                backgroundColor: BUTTON_COLORS[btn],
                boxShadow: `0 0 10px ${BUTTON_COLORS[btn]}`,
              }}
            >
              {BUTTON_LABELS[btn]}
            </div>
          ))}
        </div>
      )}

      {/* Penalty Feedback */}
      {showPenalty && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-red-400 text-xl font-bold animate-pulse pointer-events-none">
          +{PENALTIES.memoryCodeMistake / 1000}s
        </div>
      )}

      {/* Instructions */}
      <p className="text-dark-500 text-sm mt-6 text-center px-4">
        {state.showing ? 'Memorize the sequence' : 'Tap buttons in the same order'}
      </p>
    </div>
  )
}