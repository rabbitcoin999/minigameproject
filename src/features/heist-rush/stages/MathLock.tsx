'use client'

import React, { useEffect, useState, useRef, useCallback } from 'react'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'
import type { MathLockState, MathLockProblem } from '../logic'
import { createMathLockState, submitMathLockAnswer, calculateMathLockResult } from '../logic'
import { PENALTIES } from '../constants'

interface MathLockProps {
  onComplete: (result: { elapsedMs: number; penaltiesMs: number; success: boolean }) => void
}

export function MathLock({ onComplete }: MathLockProps) {
  const { play } = useSound()
  const [state, setState] = useState<MathLockState>(() => createMathLockState())
  const [showPenalty, setShowPenalty] = useState(false)
  const penaltyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const completedRef = useRef(false)

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Handle keyboard input
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && state.playerAnswer !== '') {
        const answer = parseInt(state.playerAnswer, 10)
        if (!isNaN(answer)) {
          handleSubmit(answer)
        }
      }
    },
    [state.playerAnswer]
  )

  const handleSubmit = (answer: number) => {
    setState((prev) => {
      const newState = submitMathLockAnswer(prev, answer)
      if (newState.wrongAttempts > prev.wrongAttempts) {
        play('error')
        setShowPenalty(true)
        if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
        penaltyTimeoutRef.current = setTimeout(() => setShowPenalty(false), 1000)
      } else if (newState.completed) {
        play('levelUp')
      } else {
        play('click')
      }
      return newState
    })
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Only allow numbers and minus sign
    const value = e.target.value.replace(/[^0-9-]/g, '')
    setState((prev) => ({ ...prev, playerAnswer: value }))
  }

  const currentProblem = state.problems[Math.min(state.currentIndex, state.problems.length - 1)]
  const progress = (state.currentIndex + 1) / state.problems.length

  // Auto-complete when done
  useEffect(() => {
    if (state.completed && !completedRef.current) {
      completedRef.current = true
      const result = calculateMathLockResult(state)
      onComplete(result)
    }
  }, [state.completed, onComplete])

  useEffect(() => {
    return () => {
      if (penaltyTimeoutRef.current) clearTimeout(penaltyTimeoutRef.current)
    }
  }, [])

  // Don't render the puzzle once completed (parent switches stage)
  if (state.completed) return null

  return (
    <div
      className="flex flex-col items-center justify-center min-h-[400px] p-4"
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      {/* Progress */}
      <div className="w-full max-w-md mb-6">
        <div className="flex justify-between text-sm text-dark-400 mb-2">
          <span>Problem {state.currentIndex + 1} of {state.problems.length}</span>
          <span>Wrong: {state.wrongAttempts}</span>
        </div>
        <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-primary-500 transition-all duration-300"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Problem Display */}
      <div className="mb-8">
        <div className="text-6xl font-mono font-bold text-white mb-4">
          {currentProblem.a} {currentProblem.operator} {currentProblem.b} =
        </div>
        <input
          ref={inputRef}
          type="text"
          value={state.playerAnswer}
          onChange={handleInputChange}
          className="w-48 text-center text-3xl font-mono bg-dark-800 border-2 border-dark-600 rounded-lg px-4 py-2 text-white placeholder-dark-500 focus:border-primary-500 focus:outline-none"
          placeholder="?"
          autoComplete="off"
          spellCheck={false}
          inputMode="numeric"
        />
      </div>

      {/* Number Pad for mobile */}
      <div className="grid grid-cols-3 gap-2 max-w-xs mb-4" role="group" aria-label="Number pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '⏎'].map((key) => (
          <Button
            key={key}
            onClick={() => {
              if (key === '⌫') {
                setState((prev) => ({ ...prev, playerAnswer: prev.playerAnswer.slice(0, -1) }))
              } else if (key === '⏎') {
                if (state.playerAnswer !== '') {
                  handleSubmit(parseInt(state.playerAnswer, 10))
                }
              } else {
                setState((prev) => ({ ...prev, playerAnswer: prev.playerAnswer + key }))
              }
            }}
            variant="secondary"
            className="h-14 text-xl font-mono"
            aria-label={key === '⌫' ? 'Backspace' : key === '⏎' ? 'Enter' : key}
          >
            {key}
          </Button>
        ))}
      </div>

      {/* Penalty Feedback */}
      {showPenalty && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-red-400 text-xl font-bold animate-pulse pointer-events-none">
          +{PENALTIES.mathLockWrong / 1000}s
        </div>
      )}

      {/* Instructions */}
      <p className="text-dark-500 text-sm mt-6 text-center px-4">
        Type the answer and press Enter or tap ⏎
      </p>
    </div>
  )
}