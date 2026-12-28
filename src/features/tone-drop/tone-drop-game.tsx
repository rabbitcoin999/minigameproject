'use client'

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  type TouchEvent,
} from 'react'
import Link from 'next/link'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import type { SoundId } from '@/lib/sound/sound-types'
import { Button } from '@/components/ui/button'
import {
  LANE_COUNT,
  HIT_WINDOW_MS,
  LANE_KEYS,
  LANE_SOLFEGE,
  DIFFICULTY_BPM,
  DEFAULT_DURATION_MS,
  QUICK_DURATION_MS,
  getBeatIntervalMs,
  getLeadInMs,
  generateNoteSchedule,
  judgeNote,
  findBestNoteForLane,
  markMisses,
  calculateFinalScore,
  type FallingNote,
} from './logic'
import { LEAD_IN_BEATS, HIT_LINE_PCT, NOTE_START_PCT } from './constants'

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
  const { startRun, submitScore } = useScoreSubmit()
  const { play } = useSound()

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
  const [personalBest, setPersonalBest] = useState<number | null>(null)
  const [isNewPb, setIsNewPb] = useState(false)

  // Fullscreen state
  const [fullscreen, setFullscreen] = useState(false)
  const [pseudoFull, setPseudoFull] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

  // Refs for animation loop and time
  const animationRef = useRef<number | null>(null)
  const startTimeRef = useRef<number>(0)
  const pausedTimeRef = useRef<number>(0)
  const notesRef = useRef<FallingNote[]>([])
  const laneFlashRef = useRef<Record<number, 'hit' | 'miss' | null>>({})
  const comboRef = useRef(0)
  const maxComboRef = useRef(0)

  // Derived values
  const durationMs = mode === 'quick' ? QUICK_DURATION_MS : DEFAULT_DURATION_MS
  const bpm = DIFFICULTY_BPM[difficulty]
  const beatIntervalMs = getBeatIntervalMs(bpm)
  const timeLeftMs = Math.max(0, durationMs - gameTimeMs)
  const progress = gameTimeMs / durationMs

  // Personal best loading (standard API pattern, with localStorage fallback for guest)
  useEffect(() => {
    const loadPb = async () => {
      if (player) {
        try {
          const res = await fetch(`/api/scores/personal-best?game=tone-drop&difficulty=${difficulty}`)
          if (res.ok) {
            const data = await res.json()
            if (data.best !== null && data.best !== undefined) {
              setPersonalBest(data.best)
              return
            }
          }
        } catch {
          // fall through to localStorage
        }
      }
      // Fallback for guest or API failure
      const saved = localStorage.getItem(`tone-drop-pb-${difficulty}-${mode}`)
      if (saved) setPersonalBest(parseInt(saved, 10))
    }
    loadPb()
  }, [player, difficulty, mode])

  // Forward declaration for animate's dependency
  const endGameRef = useRef<() => Promise<void>>(async () => {})

  // Stop animation loop
  const stopLoop = useCallback(() => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }
  }, [])

  // Animation loop
  const animate = useCallback(() => {
    const now = performance.now()
    const elapsed = pausedTimeRef.current + (now - startTimeRef.current)
    const clampedElapsed = Math.min(elapsed, durationMs)

    setGameTimeMs(clampedElapsed)

    // Update notes: mark misses - ref is single source of truth
    const prevNotes = notesRef.current
    const updatedNotes = markMisses(prevNotes, clampedElapsed)
    let newMisses = 0
    for (let i = 0; i < updatedNotes.length; i++) {
      if (updatedNotes[i].missed && !prevNotes[i].missed) newMisses++
    }
    notesRef.current = updatedNotes
    setNotes(updatedNotes)
    if (newMisses > 0) {
      comboRef.current = 0
      setCombo(0)
    }

    // Calculate live score/accuracy from hit notes so far
    const hitNotes = updatedNotes.filter(n => n.hit)
    const missedNotes = updatedNotes.filter(n => n.missed)
    const currentScores = hitNotes.map(n => n.score ?? 0)
    const currentTotal = updatedNotes.length
    const currentScore = calculateFinalScore(currentScores, currentTotal)
    const judgedCount = hitNotes.length + missedNotes.length
    const currentAccuracy = judgedCount > 0 ? Math.round((hitNotes.length / judgedCount) * 100) : 0

    setScore(currentScore)
    setAccuracy(currentAccuracy)
    setMissed(missedNotes.length)
    setHits(hitNotes.length)

    // Check game over
    if (clampedElapsed >= durationMs) {
      endGameRef.current()
      return
    }

    animationRef.current = requestAnimationFrame(animate)
  }, [durationMs])

  // End game logic - uses refs to avoid stale closures
  const endGame = useCallback(async () => {
    if (phase === 'over') return
    setPhase('over')
    stopLoop()

    // Calculate final results from refs (always current)
    const finalNotes = notesRef.current
    const finalScores = finalNotes
      .filter(n => n.hit)
      .map(n => n.score ?? 0)
    const finalScore = calculateFinalScore(finalScores, finalNotes.length)

    setScore(finalScore)

    // Update personal best
    const currentPb = personalBest
    const newPb = finalScore > (currentPb ?? 0)
    if (newPb) {
      setPersonalBest(finalScore)
      localStorage.setItem(`tone-drop-pb-${difficulty}-${mode}`, String(finalScore))
    }
    setIsNewPb(newPb)

    // Exit fullscreen if active
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
    }
    if (pseudoFull) {
      setPseudoFull(false)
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
  }, [phase, player, difficulty, mode, durationMs, personalBest, play, submitScore, stopLoop, pseudoFull])

  // Keep endGameRef.current fresh for animate
  useEffect(() => {
    endGameRef.current = endGame
  }, [endGame])

  const startGame = useCallback(() => {
    stopLoop()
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
    setIsNewPb(false)
    comboRef.current = 0
    maxComboRef.current = 0
    setPhase('playing')
    startTimeRef.current = performance.now()
    pausedTimeRef.current = 0
    startRun('tone-drop')

    play('toneDropStart')
    animationRef.current = requestAnimationFrame(animate)
  }, [bpm, durationMs, play, animate, stopLoop, startRun])

  const pauseGame = useCallback(() => {
    if (phase !== 'playing') return
    setPhase('paused')
    pausedTimeRef.current += performance.now() - startTimeRef.current
    stopLoop()
    play('toneDropPause')
  }, [phase, play, stopLoop])

  const resumeGame = useCallback(() => {
    if (phase !== 'paused') return
    setPhase('playing')
    startTimeRef.current = performance.now()
    play('toneDropStart')
    animationRef.current = requestAnimationFrame(animate)
  }, [phase, play, animate])

  const restartGame = useCallback(() => {
    stopLoop()
    notesRef.current = []
    setPhase('idle')
  }, [stopLoop])

  // Handle lane press (key or touch) - uses ref for current time, no gameTimeMs dep
  const handleLanePress = useCallback((lane: number) => {
    if (phase !== 'playing') return

    // Compute current game time from refs (same logic as animate)
    const now = performance.now()
    const elapsed = pausedTimeRef.current + (now - startTimeRef.current)
    const clampedElapsed = Math.min(elapsed, durationMs)

    // Visual feedback
    laneFlashRef.current[lane] = 'hit'
    setTimeout(() => {
      laneFlashRef.current[lane] = null
    }, 100)

    // Find best note in this lane
    const bestNote = findBestNoteForLane(notesRef.current, lane, clampedElapsed, HIT_WINDOW_MS)

    if (bestNote) {
      const result = judgeNote(clampedElapsed, bestNote.targetTimeMs)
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

        // Update combo using ref
        const newCombo = comboRef.current + 1
        comboRef.current = newCombo
        maxComboRef.current = Math.max(maxComboRef.current, newCombo)
        setCombo(newCombo)
        setMaxCombo(maxComboRef.current)
      } else {
        // Miss (pressed but outside window) - effectively unreachable but keep for safety
        laneFlashRef.current[lane] = 'miss'
        play('error')
        comboRef.current = 0
        setCombo(0)
      }
    } else {
      // Empty press (no note in lane)
      laneFlashRef.current[lane] = 'miss'
      play('error')
      comboRef.current = 0
      setCombo(0)
    }
  }, [phase, durationMs, play])

  // Handle key press (window-level listener; lane keys X C V B N M)
  const handleKeyDown = useCallback((e: globalThis.KeyboardEvent) => {
    if (phase !== 'playing') return
    if (e.repeat) return
    const key = e.key.toLowerCase()
    const laneIndex = (LANE_KEYS as readonly string[]).indexOf(key)
    if (laneIndex === -1) return
    handleLanePress(laneIndex)
  }, [phase, handleLanePress])

  // Cleanup - keydown listener only (animation frame managed by startGame/endGame/pause/resume)
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleKeyDown])

  // Cleanup animation frame on unmount
  useEffect(() => {
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
    }
  }, [])

  // Fullscreen handling (match racing game pattern)
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    if (!pseudoFull) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPseudoFull(false)
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [pseudoFull])

  const isFull = fullscreen || pseudoFull

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current
    if (!stage) return
    if (pseudoFull) {
      setPseudoFull(false)
      return
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {})
      return
    }
    if (stage.requestFullscreen) {
      try {
        await stage.requestFullscreen()
        return
      } catch {
        /* fall through to the in-page fullscreen */
      }
    }
    setPseudoFull(true)
  }, [pseudoFull, stageRef])

  // Shared HUD component
  const hud = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dark-800 bg-dark-900 px-5 py-3">
      <span className="text-sm text-dark-400">
        Score: <span className="text-xl font-bold text-white">{score}</span>
      </span>
      <span className="text-sm text-dark-400">
        Accuracy: <span className="font-bold text-green-400">{accuracy}%</span>
      </span>
      <span className="text-sm text-dark-400">
        Combo: <span className="font-bold text-green-400">{combo}</span>
      </span>
      <span className="text-sm text-dark-400">
        Max: <span className="font-bold text-green-400">{maxCombo}</span>
      </span>
      <span className="text-sm text-dark-400">
        Missed: <span className="font-bold text-red-400">{missed}</span>
      </span>
      <span className="text-sm text-dark-400">
        Time: <span className="font-mono font-bold text-white">{Math.ceil(timeLeftMs / 1000)}s</span>
      </span>
    </div>
  )

  // Shared progress bar
  const progressBar = (
    <div className="mt-2 h-1 bg-dark-800 rounded-full overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-primary-400 to-violet-500 transition-all duration-50"
        style={{ width: `${progress * 100}%` }}
      />
    </div>
  )

  // Render lane
  const renderLane = (lane: number) => {
    const laneNotes = notes.filter(n => n.lane === lane)
    const isFlashing = laneFlashRef.current[lane]

    return (
      <div
        key={lane}
        className="relative h-full min-w-0 flex-1 select-none border-r border-dark-700 last:border-r-0"
        onTouchStart={() => handleLanePress(lane)}
      >
        {/* Hit line */}
        <div
          className="absolute left-0 right-0 h-2 -translate-y-1/2 bg-green-400 shadow-[0_0_8px_#4ade80]"
          style={{ top: `${HIT_LINE_PCT}%` }}
        />

        {/* Lane label - pinned to bottom */}
        <div className="absolute bottom-0 left-0 right-0 h-6 flex items-center justify-center text-xs font-mono text-dark-400">
          {LANE_KEYS[lane].toUpperCase()}
          <span className="text-[8px] ml-1">{LANE_SOLFEGE[lane]}</span>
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
          // Note travels from top (NOTE_START_PCT) to hit line (HIT_LINE_PCT) over LEAD_IN_BEATS beat intervals
          const beatsAhead = (note.targetTimeMs - gameTimeMs) / beatIntervalMs
          if (beatsAhead > LEAD_IN_BEATS) return null   // don't draw notes that haven't entered the screen yet
          if (note.hit && gameTimeMs > note.targetTimeMs + 200) return null
          if (note.missed && gameTimeMs > note.targetTimeMs + HIT_WINDOW_MS + 200) return null
          const ratio = Math.min(1, 1 - beatsAhead / LEAD_IN_BEATS)
          const top = NOTE_START_PCT + ratio * (HIT_LINE_PCT - NOTE_START_PCT)

          // Bright, high-contrast colors per lane
          const LANE_COLORS = [
            '#ff6b6b', // Lane 0: Red
            '#ffa500', // Lane 1: Orange
            '#ffeb3b', // Lane 2: Yellow
            '#4ecdc4', // Lane 3: Teal
            '#45b7d1', // Lane 4: Blue
            '#9b59b6', // Lane 5: Purple
          ]
          const noteColor = note.hit
            ? '#4ade80'
            : note.missed
            ? '#f87171'
            : LANE_COLORS[lane]

          return (
            <div
              key={note.id}
              className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-7 rounded ${
                note.hit ? 'scale-125' : note.missed ? 'opacity-50' : ''
              }`}
              style={{
                top: `${top}%`,
                backgroundColor: noteColor,
                boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                border: '2px solid rgba(255,255,255,0.3)',
                zIndex: 10,
              }}
            />
          )
        })}
      </div>
    )
  }

  // Idle screen
  if (phase === 'idle') {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <Link href="/games" className="text-sm text-dark-400 hover:text-white">
            ← All games
          </Link>
          <h1 className="text-2xl font-bold text-white">🎵 Tone Drop</h1>
          <div className="text-right text-sm">
            {personalBest !== null ? (
              <span className="text-dark-400">
                Best: <span className="font-bold text-primary-400">{personalBest}</span>
              </span>
            ) : (
              <span className="text-dark-500">No best yet</span>
            )}
          </div>
        </div>

        {/* Settings */}
        <div className="mt-6 rounded-xl border border-dark-800 bg-dark-900 p-5 space-y-4">
          <div>
            <label className="block text-sm text-dark-400 mb-2">Difficulty</label>
            <select
              value={difficulty}
              onChange={e => setDifficulty(e.target.value as Difficulty)}
              className="w-full p-2 bg-dark-800 border border-dark-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-primary-400"
            >
              {Object.entries(DIFFICULTY_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm text-dark-400 mb-2">Mode</label>
            <select
              value={mode}
              onChange={e => setMode(e.target.value as Mode)}
              className="w-full p-2 bg-dark-800 border border-dark-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-primary-400"
            >
              {Object.entries(MODE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>

          <div className="text-sm text-dark-500">
            Keys: <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">X</kbd>
            <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">C</kbd>
            <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">V</kbd>
            <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">B</kbd>
            <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">N</kbd>
            <kbd className="px-1.5 py-0.5 bg-dark-800 rounded">M</kbd>
            {' '}• Tap lanes on mobile
          </div>

          <Button onClick={startGame} size="lg" className="w-full">
            Start Game
          </Button>
        </div>

        <p className="mt-4 text-center text-sm text-dark-500">
          Tap notes as they reach the green line. 6 lanes, 3 difficulties, 2 modes.
        </p>
      </div>
    )
  }

  // Playing / Paused screen
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <Link href="/games" className="text-sm text-dark-400 hover:text-white">
          ← All games
        </Link>
        <h1 className="text-2xl font-bold text-white">🎵 Tone Drop</h1>
        <div className="text-right text-sm">
          {personalBest !== null ? (
            <span className="text-dark-400">
              Best: <span className="font-bold text-primary-400">{personalBest}</span>
            </span>
          ) : (
            <span className="text-dark-500">No best yet</span>
          )}
        </div>
      </div>

      {/* HUD (shown outside stage in normal mode) */}
      {!isFull && <> {hud} {progressBar} </>}

      {/* Fullscreen button */}
      <div className="mt-3 flex justify-end">
        <Button variant="secondary" size="sm" onClick={toggleFullscreen}>
          ⛶ Full screen
        </Button>
      </div>

      {/* Game area - 6 lanes */}
      <div
        ref={stageRef}
        className={
          pseudoFull
            ? 'fixed inset-0 z-50 flex flex-col bg-dark-950'
            : fullscreen
            ? 'relative flex flex-col bg-dark-950'
            : 'mt-4 flex flex-col overflow-hidden rounded-xl border border-dark-800 bg-dark-950'
        }
        style={{ width: '100%', height: isFull ? '100vh' : '520px' }}
      >
        {isFull && (
          // Header + HUD inside fullscreen
          <div className="flex flex-col p-4 border-b border-dark-800 bg-dark-950/80 backdrop-blur-sm">
            <div className="flex items-center justify-between mb-2">
              <Link href="/games" className="text-sm text-dark-400 hover:text-white">
                ← All games
              </Link>
              <h1 className="text-2xl font-bold text-white">🎵 Tone Drop</h1>
              <div className="text-right text-sm">
                {personalBest !== null ? (
                  <span className="text-dark-400">
                    Best: <span className="font-bold text-primary-400">{personalBest}</span>
                  </span>
                ) : (
                  <span className="text-dark-500">No best yet</span>
                )}
              </div>
            </div>
            {hud}
            {progressBar}
            <div className="mt-3 flex justify-end gap-2">
              {phase === 'playing' && (
                <Button variant="secondary" size="sm" onClick={pauseGame}>
                  ⏸ Pause
                </Button>
              )}
              {phase === 'paused' && (
                <Button size="sm" onClick={resumeGame}>
                  ▶ Resume
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={toggleFullscreen}>
                ✕ Exit full screen
              </Button>
            </div>
          </div>
        )}
        <div className="flex-1 flex items-stretch" style={{ minWidth: 0 }}>
          <div className="relative flex h-full min-h-0 w-full" style={{ minWidth: 0 }}>
            {Array.from({ length: LANE_COUNT }, (_, i) => renderLane(i))}
          </div>
        </div>
      </div>

      {!isFull && (
        <>
          {/* Footer hint */}
          <div className="mt-4 text-center text-sm text-dark-500">
            {phase === 'playing'
              ? 'Press X C V B N M • Tap lanes on mobile'
              : 'Game paused — press Resume to continue'}
          </div>

          {/* Controls */}
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {phase === 'playing' && (
              <Button variant="secondary" onClick={pauseGame}>
                ⏸ Pause
              </Button>
            )}
            {phase === 'paused' && (
              <Button onClick={resumeGame}>▶ Resume</Button>
            )}
            {(phase === 'playing' || phase === 'paused') && (
              <Button variant="danger" onClick={restartGame}>
                ↻ Restart
              </Button>
            )}
          </div>
        </>
      )}

      {/* Game Over Overlay - always visible (fixed position) */}
      {phase === 'over' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-950/90 backdrop-blur-sm">
          <div className="bg-dark-900 border border-dark-800 rounded-2xl p-8 max-w-md w-full text-center">
            <h2 className="text-2xl font-bold text-white mb-2">Game Over</h2>
            <div className="text-4xl font-mono font-bold text-primary-400 mb-4">{score}</div>
            <div className="space-y-2 text-dark-400 mb-6">
              <div>Accuracy: <span className="font-bold text-white">{accuracy}%</span></div>
              <div>Max Combo: <span className="font-bold text-green-400">{maxCombo}</span></div>
              <div>Missed: <span className="font-bold text-red-400">{missed}</span></div>
            </div>
            {isNewPb && (
              <div className="text-yellow-300 mb-4 animate-pulse">🎉 New Personal Best!</div>
            )}
            <div className="flex gap-3 justify-center">
              <Button onClick={startGame} className="flex-1">
                Play Again
              </Button>
              <Button variant="secondary" onClick={restartGame} className="flex-1">
                Menu
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}