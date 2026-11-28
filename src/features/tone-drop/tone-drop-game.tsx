'use client'

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  type TouchEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import type { SoundId } from '@/lib/sound/sound-types'
import {
  LANE_COUNT,
  HIT_WINDOW_MS,
  LANE_KEYS,
  LANE_SOLFEGE,
  LEAD_IN_MS,
  DIFFICULTY_BPM,
  DEFAULT_DURATION_MS,
  QUICK_DURATION_MS,
  getBeatIntervalMs,
  generateNoteSchedule,
  judgeNote,
  findBestNoteForLane,
  markMisses,
  calculateFinalScore,
  type FallingNote,
} from './logic'

type Phase = 'idle' | 'playing' | 'paused' | 'over'
type Difficulty = 'easy' | 'medium' | 'hard'
type Mode = 'standard' | 'quick'

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy (60 BPM)',
  medium: 'Normal (90 BPM)',
  hard: 'Hard (120 BPM)',
}

const MODE_LABELS: Record<Mode, string> = {
  standard: 'Standard (60s)',
  quick: 'Quick (30s)',
}

export function ToneDropGame() {
  const { player } = useAuth()
  const { submitScore } = useScoreSubmit()
  const { play, muted, setMuted } = useSound()

  // Game state
  const [phase, setPhase] = useState<Phase>('idle')
  const [difficulty, setDifficulty] = useState<Difficulty>('medium')
  const [mode, setMode] = useState<Mode>('standard')
  const [notes, setNotes] = useState<FallingNote[]>([])
  const [gameTimeMs, setGameTimeMs] = useState(0)
  const [score, setScore] = useState(0)
  const [accuracy, setAccuracy] = useState(0)
  const [combo, setCombo] = useState(0)
  const [maxCombo, setMaxCombo] = useState(0)
  const [missed, setMissed] = useState(0)
  const [hits, setHits] = useState(0)
  const [totalNotes, setTotalNotes] = useState(0)
  const [noteScores, setNoteScores] = useState<number[]>([])
  const [personalBest, setPersonalBest] = useState<number | null>(null)

  // Refs for animation loop
  const animationRef = useRef<number | null>(null)
  const startTimeRef = useRef<number>(0)
  const pausedTimeRef = useRef<number>(0)
  const notesRef = useRef<FallingNote[]>([])
  const hitWindowRef = useRef<number[]>([])
  const laneFlashRef = useRef<{ [lane: number]: 'hit' | 'miss' | null }>({})

  // Derived values
  const durationMs = mode === 'quick' ? QUICK_DURATION_MS : DEFAULT_DURATION_MS
  const bpm = DIFFICULTY_BPM[difficulty]
  const beatIntervalMs = getBeatIntervalMs(bpm)
  const timeLeftMs = Math.max(0, durationMs - gameTimeMs)
  const progress = gameTimeMs / durationMs
  const laneElementsRef = useRef<HTMLDivElement[]>([])

  // Personal best loading
  useEffect(() => {
    if (!player) return
    // Fetch personal best from localStorage as fallback (real backend would use API)
    const saved = localStorage.getItem(`tone-drop-pb-${difficulty}-${mode}`)
    if (saved) setPersonalBest(parseInt(saved, 10))
  }, [player, difficulty, mode])

  // Animation loop
  const animate = useCallback(() => {
    const now = performance.now()
    const elapsed = pausedTimeRef.current + (now - startTimeRef.current)
    const clampedElapsed = Math.min(elapsed, durationMs)

    setGameTimeMs(clampedElapsed)

    // Update notes: mark misses
    setNotes(prev => {
      const updated = markMisses(prev, clampedElapsed)
      notesRef.current = updated
      return updated
    })

    // Calculate live score/accuracy from hit notes so far
    const hitNotes = notesRef.current.filter(n => n.hit)
    const missedNotes = notesRef.current.filter(n => n.missed)
    const currentScores = hitNotes.map(n => n.score ?? 0)
    const currentTotal = notesRef.current.length
    const currentScore = calculateFinalScore(currentScores, currentTotal)
    const currentAccuracy = currentTotal > 0 ? Math.round((hitNotes.length / currentTotal) * 100) : 0

    setScore(currentScore)
    setAccuracy(currentAccuracy)
    setMissed(missedNotes.length)
    setHits(hitNotes.length)

    // Check game over
    if (clampedElapsed >= durationMs) {
      endGame()
      return
    }

    animationRef.current = requestAnimationFrame(animate)
  }, [durationMs])

  const startGame = useCallback(() => {
    // Generate note schedule
    const schedule = generateNoteSchedule({ bpm, durationMs })
    const newNotes: FallingNote[] = schedule.map((n, i) => ({
      ...n,
      id: i + 1,
    }))
    setTotalNotes(newNotes.length)
    setNotes(newNotes)
    notesRef.current = newNotes

    // Reset game state
    setGameTimeMs(0)
    setScore(0)
    setAccuracy(0)
    setCombo(0)
    setMaxCombo(0)
    setMissed(0)
    setHits(0)
    setNoteScores([])
    setPhase('playing')
    startTimeRef.current = performance.now()
    pausedTimeRef.current = 0

    play('toneDropStart')
    animationRef.current = requestAnimationFrame(animate)
  }, [bpm, durationMs, play, animate])

  const pauseGame = useCallback(() => {
    if (phase !== 'playing') return
    setPhase('paused')
    pausedTimeRef.current += performance.now() - startTimeRef.current
    if (animationRef.current) cancelAnimationFrame(animationRef.current)
    play('toneDropPause')
  }, [phase, play])

  const resumeGame = useCallback(() => {
    if (phase !== 'paused') return
    setPhase('playing')
    startTimeRef.current = performance.now()
    play('toneDropStart')
    animationRef.current = requestAnimationFrame(animate)
  }, [phase, play, animate])

  const endGame = useCallback(async () => {
    if (phase === 'over') return
    setPhase('over')
    if (animationRef.current) cancelAnimationFrame(animationRef.current)

    // Calculate final results
    const finalScores = notesRef.current
      .filter(n => n.hit)
      .map(n => n.score ?? 0)
    const finalScore = calculateFinalScore(finalScores, notesRef.current.length)

    setScore(finalScore)
    setNoteScores(finalScores)

    // Update personal best
    if (finalScore > (personalBest ?? 0)) {
      setPersonalBest(finalScore)
      localStorage.setItem(`tone-drop-pb-${difficulty}-${mode}`, String(finalScore))
    }

    // Submit score if authenticated
    if (player) {
      try {
        await submitScore({
          gameKey: 'tone-drop',
          score: finalScore,
          difficulty,
          durationMs,
        })
      } catch (e) {
        console.error('Score submission failed:', e)
      }
    }

    play('toneDropGameOver')
  }, [phase, player, difficulty, mode, durationMs, personalBest, play, submitScore])

  const restartGame = useCallback(() => {
    setPhase('idle')
  }, [])

  // Handle lane press (key or touch) - defined first for closure
  const handleLanePress = useCallback((lane: number) => {
    if (phase !== 'playing') return
    const now = gameTimeMs

    // Visual feedback
    laneFlashRef.current[lane] = 'hit'
    setTimeout(() => {
      laneFlashRef.current[lane] = null
    }, 100)

    // Find best note in this lane
    const bestNote = findBestNoteForLane(notesRef.current, lane, now, HIT_WINDOW_MS)

    if (bestNote) {
      const result = judgeNote(now, bestNote.targetTimeMs)
      if (result.hit) {
        // Mark note as hit
        setNotes(prev => prev.map(n =>
          n.id === bestNote.id ? { ...n, hit: true, errorMs: result.errorMs, score: result.score } : n
        ))
        notesRef.current = notesRef.current.map(n =>
          n.id === bestNote.id ? { ...n, hit: true, errorMs: result.errorMs, score: result.score } : n
        )

        // Play note sound (lane is 0-5, SoundId has note1..note6)
        play(`note${lane + 1}` as SoundId)

        // Update combo
        const newCombo = combo + 1
        setCombo(newCombo)
        setMaxCombo(Math.max(maxCombo, newCombo))
      } else {
        // Miss (pressed but outside window)
        laneFlashRef.current[lane] = 'miss'
        play('error')
        setCombo(0)
      }
    } else {
      // Empty press (no note in lane)
      laneFlashRef.current[lane] = 'miss'
      play('error')
      setCombo(0)
    }
  }, [phase, gameTimeMs, combo, maxCombo, play])

  // Handle key press (window-level listener; lane keys X C V B N M)
  const handleKeyDown = useCallback((e: globalThis.KeyboardEvent) => {
    if (phase !== 'playing') return
    const key = e.key.toLowerCase()
    const laneIndex = (LANE_KEYS as readonly string[]).indexOf(key)
    if (laneIndex === -1) return
    handleLanePress(laneIndex)
  }, [phase, handleLanePress])

  // Handle touch (for main game area only - lanes have their own handler)
  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (phase !== 'playing') return
    e.preventDefault()
    const touch = e.touches[0]
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = touch.clientX - rect.left
    const laneWidth = rect.width / LANE_COUNT
    const laneIndex = Math.min(Math.floor(x / laneWidth), LANE_COUNT - 1)
    handleLanePress(laneIndex)
  }, [phase])

  // Cleanup
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
    }
  }, [handleKeyDown])

  // Render lane
  const renderLane = (lane: number) => {
    const laneNotes = notes.filter(n => n.lane === lane)
    const isFlashing = laneFlashRef.current[lane]

    return (
      <div
        key={lane}
        className="relative flex-1 border-r border-white/10 last:border-r-0"
        style={{ height: '100%' }}
        ref={el => { laneElementsRef.current[lane] = el! }}
        onTouchStart={handleTouchStart}
      >
        {/* Hit line */}
        <div className="absolute bottom-8 left-0 right-0 h-1 bg-green-400/50" />

        {/* Lane label */}
        <div className="absolute bottom-0 left-0 right-0 h-8 flex items-center justify-center text-xs font-mono text-white/60">
          {LANE_KEYS[lane].toUpperCase()}<br />
          <span className="text-[9px]">{LANE_SOLFEGE[lane]}</span>
        </div>

        {/* Flash overlay */}
        {isFlashing === 'hit' && (
          <div className="absolute inset-0 bg-green-400/30 pointer-events-none animate-flash" />
        )}
        {isFlashing === 'miss' && (
          <div className="absolute inset-0 bg-red-500/30 pointer-events-none animate-flash" />
        )}

        {/* Falling notes */}
        {laneNotes.map(note => {
          const noteTop = Math.min(100, ((note.targetTimeMs - gameTimeMs) / beatIntervalMs) * (100 / 8) + 12)
          const isPast = note.targetTimeMs < gameTimeMs - HIT_WINDOW_MS
          const isHit = note.hit
          const isMissed = note.missed

          if (isPast && !isHit && !isMissed) return null // Will be marked missed by markMisses

          return (
            <div
              key={note.id}
              className={`absolute left-1/2 -translate-x-1/2 w-8 h-6 rounded transition-all duration-50 ${
                isHit ? 'bg-green-400 scale-125' : isMissed ? 'bg-red-500 opacity-50' : 'bg-purple-300'
              }`}
              style={{
                top: `${noteTop}%`,
                backgroundColor: isHit
                  ? '#4ade80'
                  : isMissed
                  ? '#f87171'
                  : `hsl(${270 + lane * 10}, 70%, 65%)`,
              }}
            />
          )
        })}
      </div>
    )
  }

  // Idle/Config screen
  if (phase === 'idle') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-950 via-violet-900 to-purple-950 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white/5 backdrop-blur-sm rounded-2xl p-6 border border-white/10">
          <h1 className="text-4xl font-bold text-center mb-2 text-purple-300">Tone Drop</h1>
          <p className="text-center text-white/70 mb-6">6-lane rhythm game — tap notes in time with the beat!</p>

          <div className="space-y-4 mb-6">
            <div>
              <label className="block text-sm text-white/80 mb-2">Difficulty</label>
              <select
                value={difficulty}
                onChange={e => setDifficulty(e.target.value as Difficulty)}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {(Object.keys(DIFFICULTY_LABELS) as Difficulty[]).map(d => (
                  <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm text-white/80 mb-2">Mode</label>
              <select
                value={mode}
                onChange={e => setMode(e.target.value as Mode)}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {(Object.keys(MODE_LABELS) as Mode[]).map(m => (
                  <option key={m} value={m}>{MODE_LABELS[m]}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-6 text-center">
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-2xl font-bold text-purple-300">{bpm} BPM</div>
              <div className="text-xs text-white/60">Tempo</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-2xl font-bold text-purple-300">{durationMs / 1000}s</div>
              <div className="text-xs text-white/60">Duration</div>
            </div>
          </div>

          <div className="text-xs text-white/50 text-center mb-4">
            Keys: <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">X</kbd>
            <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">C</kbd>
            <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">V</kbd>
            <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">B</kbd>
            <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">N</kbd>
            <kbd className="px-1.5 py-0.5 bg-white/10 rounded mx-0.5">M</kbd>
            {' | Mobile: tap the 6 zones'}
          </div>

          {personalBest !== null && (
            <div className="text-center text-sm text-purple-300 mb-4">
              Personal Best: <span className="font-bold">{personalBest}</span>
            </div>
          )}

          <button
            onClick={startGame}
            className="w-full bg-gradient-to-r from-purple-500 to-violet-600 text-white py-3 rounded-lg font-semibold text-lg hover:from-purple-400 hover:to-violet-500 transition-all"
          >
            Start Game
          </button>
        </div>
      </div>
    )
  }

  // Game Over screen
  if (phase === 'over') {
    const finalAcc = totalNotes > 0 ? Math.round((hits / totalNotes) * 100) : 0
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-950 via-violet-900 to-purple-950 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white/5 backdrop-blur-sm rounded-2xl p-6 border border-white/10 text-center">
          <h1 className="text-3xl font-bold text-purple-300 mb-2">Game Over</h1>
          <div className="text-5xl font-bold text-white mb-6 font-mono">{score}</div>

          <div className="grid grid-cols-3 gap-4 mb-6 text-white/80">
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-xl font-bold">{finalAcc}%</div>
              <div className="text-xs">Accuracy</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-xl font-bold">{maxCombo}</div>
              <div className="text-xs">Max Combo</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-xl font-bold">{missed}</div>
              <div className="text-xs">Missed</div>
            </div>
          </div>

          <div className="flex gap-3 justify-center mb-4">
            <button
              onClick={restartGame}
              className="bg-white/10 hover:bg-white/20 text-white px-6 py-2 rounded-lg transition-colors"
            >
              Play Again
            </button>
            <button
              onClick={() => setPhase('idle')}
              className="bg-purple-500 hover:bg-purple-400 text-white px-6 py-2 rounded-lg transition-colors"
            >
              Change Settings
            </button>
          </div>

          {personalBest !== null && (
            <div className="text-sm text-purple-300">
              Personal Best: <span className="font-bold">{personalBest}</span>
            </div>
          )}
        </div>
      </div>
    )
  }

  // Playing / Paused screen
  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-950 via-violet-900 to-purple-950 flex flex-col">
      {/* Header */}
      <header className="p-4 flex items-center justify-between border-b border-white/10 bg-white/5">
        <h1 className="text-xl font-bold text-purple-300">Tone Drop</h1>
        <div className="flex items-center gap-4">
          <span className="text-sm text-white/70">
            {difficulty} • {mode}
          </span>
          <button
            onClick={() => setMuted(!muted)}
            className="p-2 bg-white/5 rounded-lg hover:bg-white/10 transition-colors"
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {phase === 'playing' && (
            <button
              onClick={pauseGame}
              className="px-3 py-1 bg-white/10 rounded-lg text-sm text-white/80 hover:bg-white/20 transition-colors"
            >
              Pause
            </button>
          )}
          {phase === 'paused' && (
            <button
              onClick={resumeGame}
              className="px-3 py-1 bg-purple-500 rounded-lg text-sm text-white hover:bg-purple-400 transition-colors"
            >
              Resume
            </button>
          )}
        </div>
      </header>

      {/* HUD */}
      <div className="flex flex-wrap justify-center gap-4 px-4 py-2 bg-white/5 border-b border-white/10 text-sm">
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Score: </span>
          <span className="font-mono font-bold text-xl text-white">{score}</span>
        </div>
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Accuracy: </span>
          <span className="font-mono font-bold text-white">{accuracy}%</span>
        </div>
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Combo: </span>
          <span className="font-mono font-bold text-green-400">{combo}</span>
        </div>
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Max: </span>
          <span className="font-mono font-bold text-green-400">{maxCombo}</span>
        </div>
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Missed: </span>
          <span className="font-mono font-bold text-red-400">{missed}</span>
        </div>
        <div className="bg-white/5 px-3 py-1 rounded-lg">
          <span className="text-white/60">Time: </span>
          <span className="font-mono font-bold text-white">
            {Math.ceil(timeLeftMs / 1000)}s
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-white/10 px-4">
        <div
          className="h-full bg-gradient-to-r from-purple-400 to-violet-500 transition-all duration-50"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      {/* Game area - 6 lanes */}
      <main className="flex-1 flex overflow-hidden p-4">
        {Array.from({ length: LANE_COUNT }, (_, i) => renderLane(i))}
      </main>

      {/* Footer hint */}
      <footer className="p-3 text-center text-xs text-white/40 border-t border-white/10 bg-white/5">
        {phase === 'playing'
          ? 'Press X C V B N M • Tap lanes on mobile'
          : 'Game paused — press Resume to continue'}
      </footer>
    </div>
  )
}