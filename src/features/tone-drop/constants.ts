// Tone Drop constants — pure config values, no logic

export const LANE_COUNT = 6
export const HIT_WINDOW_MS = 500
export const MAX_NOTE_SCORE = 100
export const DEFAULT_DURATION_MS = 60_000
export const QUICK_DURATION_MS = 30_000
// Lead-in: 12 beats for comfortable visual approach (~8s at 90 BPM)
export const LEAD_IN_BEATS = 12
export const getLeadInMs = (bpm: number): number => {
  const beatIntervalMs = Math.round(60_000 / bpm)
  return LEAD_IN_BEATS * beatIntervalMs
}

// Layout constants (percentage-based for responsive design)
export const HIT_LINE_PCT = 88
export const NOTE_START_PCT = 5

export const DIFFICULTY_BPM = {
  easy: 60,
  medium: 90,
  hard: 120,
} as const

export const NOTE_FREQUENCIES = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  349.23, // F4
  392.00, // G4
  440.00, // A4
] as const

export const LANE_KEYS = ['x', 'c', 'v', 'b', 'n', 'm'] as const
export const LANE_SOLFEGE = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La'] as const