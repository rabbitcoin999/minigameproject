// Tone Drop game logic — pure functions, no React

import {
  LANE_COUNT,
  HIT_WINDOW_MS,
  MAX_NOTE_SCORE,
  DEFAULT_DURATION_MS,
  QUICK_DURATION_MS,
  DIFFICULTY_BPM,
  NOTE_FREQUENCIES,
  LANE_KEYS,
  LANE_SOLFEGE,
  LEAD_IN_BEATS,
  getLeadInMs,
} from './constants.ts'

import type { FallingNote, Note, HitResult } from './types.ts'

export {
  LANE_COUNT,
  HIT_WINDOW_MS,
  MAX_NOTE_SCORE,
  DEFAULT_DURATION_MS,
  QUICK_DURATION_MS,
  DIFFICULTY_BPM,
  NOTE_FREQUENCIES,
  LANE_KEYS,
  LANE_SOLFEGE,
  LEAD_IN_BEATS,
  getLeadInMs,
}

export type { FallingNote, Note }

// Beat interval from BPM
export function getBeatIntervalMs(bpm: number): number {
  return Math.round(60_000 / bpm)
}

// Difficulty config
export function getDifficultyConfig(difficulty: 'easy' | 'medium' | 'hard'): { bpm: number; beatIntervalMs: number } {
  const bpm = DIFFICULTY_BPM[difficulty]
  return { bpm, beatIntervalMs: getBeatIntervalMs(bpm) }
}

// Mode config
export function getModeConfig(mode: 'standard' | 'quick'): { durationMs: number } {
  return { durationMs: mode === 'quick' ? QUICK_DURATION_MS : DEFAULT_DURATION_MS }
}

// Generate note schedule for the full game duration.
// First note lands after the lead-in (12 beats); subsequent notes one beat interval apart.
// Count = floor((durationMs - leadInMs) / interval), so every note lands strictly before game end.
export function generateNoteSchedule(config: { bpm: number; durationMs: number }): Note[] {
  const { bpm, durationMs } = config
  const interval = getBeatIntervalMs(bpm)
  const leadInMs = getLeadInMs(bpm)
  const count = Math.floor((durationMs - leadInMs) / interval)
  const notes: Note[] = []

  for (let k = 0; k < count; k++) {
    notes.push({
      lane: Math.floor(Math.random() * LANE_COUNT),
      targetTimeMs: leadInMs + k * interval,
    })
  }

  return notes
}

// Calculate note score from error in ms: 100 * (1 - abs(error) / 500), clamped [0,100], rounded
export function calculateNoteScore(errorMs: number): number {
  const absError = Math.abs(errorMs)
  if (absError >= HIT_WINDOW_MS) return 0
  const score = Math.round(MAX_NOTE_SCORE * (1 - absError / HIT_WINDOW_MS))
  return Math.max(0, Math.min(MAX_NOTE_SCORE, score))
}

// Judge a hit attempt: returns hit status, score, and error
export function judgeNote(playerTimeMs: number, noteTargetTimeMs: number): HitResult {
  const errorMs = playerTimeMs - noteTargetTimeMs
  const absError = Math.abs(errorMs)

  if (absError > HIT_WINDOW_MS) {
    return { hit: false, score: 0, errorMs }
  }

  // Exactly at boundary (500ms) counts as hit but scores 0
  return {
    hit: true,
    score: calculateNoteScore(errorMs),
    errorMs,
  }
}

// Find best unhit note in lane within hit window
export function findBestNoteForLane(
  notes: FallingNote[],
  lane: number,
  playerTimeMs: number,
  hitWindowMs: number
): FallingNote | null {
  let best: FallingNote | null = null
  let bestError = Infinity

  for (const note of notes) {
    if (note.lane !== lane) continue
    if (note.hit) continue
    if (note.missed) continue

    const error = Math.abs(playerTimeMs - note.targetTimeMs)
    if (error <= hitWindowMs && error < bestError) {
      bestError = error
      best = note
    }
  }

  return best
}

// Mark notes as missed if their hit window has passed.
// Every returned note has an explicit `missed` boolean.
// Only creates new object when missed status actually changes.
export function markMisses(notes: FallingNote[], now: number): FallingNote[] {
  return notes.map(note => {
    if (note.hit || note.missed) return note
    const missed = note.targetTimeMs + HIT_WINDOW_MS < now
    if (note.missed === missed) return note
    return { ...note, missed }
  })
}

// Calculate final normalized average score (0-100)
export function calculateFinalScore(noteScores: number[], totalNotes: number): number {
  if (totalNotes === 0) return 0
  const sum = noteScores.reduce((acc, s) => acc + s, 0)
  return Math.round(sum / totalNotes)
}