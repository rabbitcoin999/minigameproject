'use client'

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  type KeyboardEvent,
} from 'react'
import Link from 'next/link'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit, requestGameSession } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'
import {
  MathLock,
} from './stages/MathLock'
import {
  WireConnect,
} from './stages/WireConnect'
import {
  MemoryCode,
} from './stages/MemoryCode'
import {
  GoldRush,
} from './stages/GoldRush'
import {
  Getaway,
} from './stages/Getaway'
import {
  STAGE_CONFIGS,
  PENALTIES,
  TRANSITION_DURATION_MS,
  GOLD_RUSH_DURATION_MS,
} from './constants'
import type { StageResult, HeistRushGameState, GoldRushState } from './logic'
import {
  createInitialGameState,
  startGame,
  completeStage,
  finishTransition,
  calculateFinalTime,
} from './logic'

type StageComponentProps = {
  onComplete: (result: { elapsedMs: number; penaltiesMs: number; success: boolean; collectedCount?: number; hitCount?: number }) => void
}

const StageComponents: Record<string, React.ComponentType<StageComponentProps>> = {
  'math-lock': MathLock,
  'wire-connect': WireConnect,
  'memory-code': MemoryCode,
  'gold-rush': GoldRush,
  'getaway': Getaway,
}

export function HeistRushGame() {
  const { player } = useAuth()
  const { submitScore, submitting } = useScoreSubmit()
  const { play } = useSound()

  // Game state
  const [gameState, setGameState] = useState<HeistRushGameState>(() => createInitialGameState())
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [personalBest, setPersonalBest] = useState<number | null>(null)
  const [isNewPb, setIsNewPb] = useState(false)
  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'error' | 'guest' | null>(null)

  // Timer for total elapsed time display during play
  const [displayTotalTime, setDisplayTotalTime] = useState(0)
  const animationRef = useRef<number | null>(null)
  const startTimeRef = useRef<number>(0)
  const pausedTimeRef = useRef<number>(0)

  // Gold rush bonus tracking
  const goldRushBonusRef = useRef(0)

  // Track if we've already submitted for this completion to prevent duplicate submissions
  const hasSubmittedRef = useRef(false)

  // Load personal best
  useEffect(() => {
    const loadPb = async () => {
      if (player) {
        try {
          const res = await fetch('/api/scores/personal-best?game=heist-rush')
          if (res.ok) {
            const data = await res.json()
            if (data.best !== null && data.best !== undefined) {
              setPersonalBest(data.best)
              return
            }
          }
        } catch {
          // fall through
        }
      }
      const saved = localStorage.getItem('heist-rush-pb')
      if (saved) setPersonalBest(parseInt(saved, 10))
    }
    loadPb()
  }, [player])

  // Animation loop for display timer
  const animate = useCallback((currentTime: number) => {
    if (gameState.phase === 'playing' && startTimeRef.current > 0) {
      const elapsed = currentTime - startTimeRef.current - pausedTimeRef.current
      setDisplayTotalTime(elapsed)
    }
    animationRef.current = requestAnimationFrame(animate)
  }, [gameState.phase])

  useEffect(() => {
    if (gameState.phase === 'playing') {
      if (startTimeRef.current === 0) startTimeRef.current = performance.now()
      animationRef.current = requestAnimationFrame(animate)
    }
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
    }
  }, [gameState.phase, animate])

  // Request session token when starting
  const handleStart = useCallback(async () => {
    const token = await requestGameSession('heist-rush')
    setSessionToken(token)
    setGameState((prev) => startGame(prev))
    startTimeRef.current = performance.now()
    pausedTimeRef.current = 0
    play('start')
  }, [play])

  // Handle stage completion
  const handleStageComplete = useCallback(
    (result: { elapsedMs: number; penaltiesMs: number; success: boolean; collectedCount?: number; hitCount?: number }) => {
      // Track gold rush bonus
      if (gameState.currentStageIndex === 3 && result.collectedCount) {
        goldRushBonusRef.current = result.collectedCount * 1000 // 1s per bar
      }

      const stageResult: StageResult = {
        stageKey: STAGE_CONFIGS[gameState.currentStageIndex].key,
        elapsedMs: result.elapsedMs,
        penaltiesMs: result.penaltiesMs,
        success: result.success,
      }

      setGameState((prev) => completeStage(prev, stageResult))
    },
    [gameState.currentStageIndex]
  )

  // Handle transition complete
  const handleTransitionComplete = useCallback(() => {
    setGameState((prev) => finishTransition(prev))
    play('click')
  }, [play])

  // Auto-dismiss transition overlay after TRANSITION_DURATION_MS
  useEffect(() => {
    if (gameState.phase === 'transition') {
      const timer = setTimeout(() => {
        setGameState((prev) => finishTransition(prev))
        play('click')
      }, TRANSITION_DURATION_MS)
      return () => clearTimeout(timer)
    }
  }, [gameState.phase, play])

  // Handle game completion
  useEffect(() => {
    if (gameState.phase === 'complete' && !hasSubmittedRef.current) {
      hasSubmittedRef.current = true
      const finalTime = calculateFinalTime(gameState) - goldRushBonusRef.current
      const totalPenalties = gameState.totalPenaltiesMs

      // Save score if logged in
      if (player) {
        setSaveState('saving')
        submitScore({
          gameKey: 'heist-rush',
          score: totalPenalties, // tie-breaker
          completionTime: Math.round(finalTime),
          difficulty: null,
          durationMs: Math.round(finalTime),
          sessionToken,
        }).then((result) => {
          if (result.ok) {
            setSaveState('saved')
            setIsNewPb(result.isNewPersonalBest ?? false)
            if (result.isNewPersonalBest) {
              play('levelUp')
              const newBest = Math.round(finalTime)
              setPersonalBest(newBest)
              localStorage.setItem('heist-rush-pb', String(newBest))
            }
          } else {
            setSaveState('error')
          }
        })
      } else {
        // Guest mode
        setSaveState('guest')
        if (personalBest === null || finalTime < personalBest) {
          setPersonalBest(Math.round(finalTime))
          localStorage.setItem('heist-rush-pb', String(Math.round(finalTime)))
          setIsNewPb(true)
          play('levelUp')
        }
      }
    }
  }, [gameState.phase, gameState.totalPenaltiesMs, player, submitScore, sessionToken, personalBest, play])

  // Reset game
  const handleReset = useCallback(() => {
    setGameState(createInitialGameState())
    setSessionToken(null)
    setSaveState(null)
    setIsNewPb(false)
    setDisplayTotalTime(0)
    startTimeRef.current = 0
    pausedTimeRef.current = 0
    goldRushBonusRef.current = 0
    hasSubmittedRef.current = false
    play('click')
  }, [play])

  // Current stage info
  const currentStage = STAGE_CONFIGS[gameState.currentStageIndex]
  const isComplete = gameState.phase === 'complete'
  const isTransition = gameState.phase === 'transition'
  const isPlaying = gameState.phase === 'playing'

  // Progress calculation
  const completedStages = gameState.stageResults.length
  const totalStages = STAGE_CONFIGS.length
  const progress = completedStages / totalStages

  return (
    <div className="min-h-screen bg-dark-950 text-white">
      {/* Background */}
      <div className="fixed inset-0 bg-gradient-to-b from-orange-900/20 via-dark-950 to-dark-950" />

      {/* Navbar spacer */}
      <div className="h-16" />

      <main className="relative z-10 mx-auto max-w-4xl px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <Link href="/games" className="text-sm text-dark-400 hover:text-white">
            ← All games
          </Link>
          <h1 className="text-2xl font-bold text-white">🏦 Heist Rush</h1>
          <div className="w-24" />
        </div>

        {/* Mission Progress Bar */}
        <div className="mb-6 p-4 bg-dark-900/50 border border-dark-700 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-dark-300">Mission Progress</span>
            <span className="text-sm font-mono text-primary-400">
              {completedStages} / {totalStages} stages
            </span>
          </div>
          <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-orange-500 to-red-500 transition-all duration-500"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <div className="flex justify-between mt-2">
            {STAGE_CONFIGS.map((stage, i) => (
              <div
                key={stage.key}
                className={`flex flex-col items-center gap-1 transition-all ${
                  i < completedStages
                    ? 'text-green-400'
                    : i === gameState.currentStageIndex && isPlaying
                    ? 'text-orange-400'
                    : 'text-dark-500'
                }`}
              >
                <span className="text-2xl" style={{ filter: i < completedStages ? 'drop-shadow(0 0 8px #22c55e)' : 'none' }}>
                  {stage.icon}
                </span>
                <span className="text-xs font-medium">{stage.label}</span>
                {i < completedStages && <span className="text-xs text-green-400">✓</span>}
              </div>
            ))}
          </div>
        </div>

        {/* Total Timer */}
        {isPlaying && (
          <div className="mb-6 p-4 bg-dark-900/50 border border-dark-700 rounded-xl text-center">
            <div className="text-sm text-dark-400">Total Time</div>
            <div className="text-3xl font-mono font-bold text-primary-400 tabular-nums">
              {(displayTotalTime / 1000).toFixed(1)}s
            </div>
            <div className="text-xs text-dark-500 mt-1">
              Penalties: {(gameState.totalPenaltiesMs / 1000).toFixed(1)}s
            </div>
          </div>
        )}

        {/* Transition Screen */}
        {isTransition && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in">
            <div className="text-center p-8 animate-slide-up">
              <div className="text-6xl mb-4">{currentStage?.icon}</div>
              <h2 className="text-3xl font-bold text-white mb-2">{currentStage?.label}</h2>
              <p className="text-lg text-dark-300">{currentStage?.storyText}</p>
              <div className="mt-6 h-2 w-64 bg-dark-800 rounded-full overflow-hidden mx-auto">
                <div
                  className="h-full bg-primary-500 animate-pulse"
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Game Content */}
        <div className={`relative min-h-[500px] ${isTransition ? 'pointer-events-none opacity-50' : ''}`}>
          {gameState.phase === 'idle' && (
            <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8">
              <div className="text-8xl mb-6 animate-bounce-slow">🏦</div>
              <h2 className="text-4xl font-bold text-white mb-4">Heist Rush</h2>
              <p className="text-lg text-dark-300 mb-8 max-w-md">
                Complete a 5-stage bank heist as fast as possible.
                Each mistake adds time penalties. Can you beat the clock?
              </p>
              <div className="space-y-3 mb-8">
                {STAGE_CONFIGS.map((stage) => (
                  <div key={stage.key} className="flex items-center gap-4 text-left px-8">
                    <span className="text-2xl">{stage.icon}</span>
                    <div>
                      <div className="font-medium">{stage.label}</div>
                      <div className="text-sm text-dark-400">{stage.storyText}</div>
                    </div>
                  </div>
                ))}
              </div>
              <Button
                onClick={handleStart}
                size="lg"
                className="w-64 text-lg"
                disabled={submitting}
              >
                Start Heist
              </Button>
            </div>
          )}

          {isPlaying && currentStage && (
            <div className="relative">
              <div className="mb-4 p-3 bg-dark-900/50 border border-dark-700 rounded-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{currentStage.icon}</span>
                    <div>
                      <div className="font-medium text-white">{currentStage.label}</div>
                      <div className="text-sm text-dark-400">{currentStage.storyText}</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm text-dark-400">Stage {gameState.currentStageIndex + 1} of {totalStages}</div>
                    <div className="font-mono text-primary-400">
                      {(displayTotalTime / 1000).toFixed(1)}s
                    </div>
                  </div>
                </div>
              </div>

              {React.createElement(StageComponents[currentStage.key], { onComplete: handleStageComplete })}
            </div>
          )}

          {isTransition && currentStage && (
            <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8">
              <div className="text-6xl mb-4">{currentStage.icon}</div>
              <h3 className="text-2xl font-bold text-primary-400 mb-2">
                {currentStage.label} Complete!
              </h3>
              <p className="text-dark-300">
                {gameState.stageResults[gameState.stageResults.length - 1]?.elapsedMs
                  ? `Time: ${(gameState.stageResults[gameState.stageResults.length - 1]!.elapsedMs / 1000).toFixed(1)}s`
                  : ''}
              </p>
            </div>
          )}

          {isComplete && (
            <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 animate-fade-in">
              <div className="text-8xl mb-4">🏁</div>
              <h2 className="text-4xl font-bold text-green-400 mb-2">Mission Complete!</h2>

              <div className="bg-dark-900/50 border border-dark-700 rounded-xl p-6 mb-8 w-full max-w-md">
                <div className="grid grid-cols-2 gap-4 mb-4">
                  <div className="text-center p-3 bg-dark-800 rounded-lg">
                    <div className="text-sm text-dark-400">Total Time</div>
                    <div className="text-3xl font-mono font-bold text-white tabular-nums">
                      {(calculateFinalTime(gameState) / 1000).toFixed(1)}s
                    </div>
                  </div>
                  <div className="text-center p-3 bg-dark-800 rounded-lg">
                    <div className="text-sm text-dark-400">Penalties</div>
                    <div className="text-3xl font-mono font-bold text-red-400 tabular-nums">
                      {(gameState.totalPenaltiesMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                </div>

                {goldRushBonusRef.current > 0 && (
                  <div className="text-center p-3 bg-yellow-900/30 border border-yellow-500/30 rounded-lg mb-4">
                    <div className="text-sm text-yellow-300">Gold Rush Bonus</div>
                    <div className="text-2xl font-mono font-bold text-yellow-400">
                      -{(goldRushBonusRef.current / 1000).toFixed(1)}s
                    </div>
                  </div>
                )}

                <div className="text-center p-3 bg-primary-500/10 border border-primary-500/30 rounded-lg">
                  <div className="text-sm text-primary-400">Final Time</div>
                  <div className="text-3xl font-mono font-bold text-primary-400 tabular-nums">
                    {((calculateFinalTime(gameState) - goldRushBonusRef.current) / 1000).toFixed(1)}s
                  </div>
                </div>
              </div>

              {/* Personal Best */}
              {personalBest !== null && (
                <div className="mb-6 p-4 bg-dark-900/50 border border-dark-700 rounded-xl w-full max-w-md">
                  <div className="text-sm text-dark-400">Personal Best</div>
                  <div className="text-2xl font-mono font-bold text-primary-400">
                    {(personalBest / 1000).toFixed(1)}s
                  </div>
                  {isNewPb && (
                    <div className="text-sm text-green-400 mt-1 animate-pulse">🎉 New Record!</div>
                  )}
                </div>
              )}

              {/* Save Status */}
              {saveState === 'saving' && (
                <div className="mb-4 text-primary-400 animate-pulse">Saving score...</div>
              )}
              {saveState === 'saved' && (
                <div className="mb-4 text-green-400">Score saved! {isNewPb && '🎉 New PB!'}</div>
              )}
              {saveState === 'error' && (
                <div className="mb-4 text-red-400">Failed to save score</div>
              )}
              {saveState === 'guest' && (
                <div className="mb-4 text-dark-400">
                  {isNewPb ? 'New personal best! (guest mode)' : 'Log in to save scores'}
                </div>
              )}

              <div className="flex gap-4 mt-6">
                <Button onClick={handleReset} size="lg" variant="secondary">
                  Play Again
                </Button>
                <Link href="/games">
                  <Button size="lg" variant="secondary">
                    Back to Games
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Footer hint */}
        <p className="text-center text-dark-500 text-sm mt-8">
          Keyboard: Math Lock = type numbers + Enter | Wire Connect = click wires | Memory Code = click buttons | Gold Rush = click gold | Getaway = ← → or A/D
        </p>
      </main>
    </div>
  )
}