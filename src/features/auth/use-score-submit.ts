'use client'

import { useCallback, useRef, useState } from 'react'

export interface ScoreSubmissionPayload {
  gameKey: string
  score: number
  completionTime?: number | null
  difficulty?: string | null
  durationMs: number
}

export interface ScoreSubmissionResult {
  ok: boolean
  isNewPersonalBest?: boolean
  previousBest?: number | null
  error?: string
}

export function useScoreSubmit() {
  const [submitting, setSubmitting] = useState(false)
  const runRef = useRef<Promise<string | null> | null>(null)

  // Call whenever a new run starts. The request runs in the background.
  const startRun = useCallback((gameKey: string) => {
    runRef.current = requestGameSession(gameKey)
  }, [])

  const submitScore = async (payload: ScoreSubmissionPayload): Promise<ScoreSubmissionResult> => {
    setSubmitting(true)
    // Take this run's session before awaiting, so a restart cannot swap it.
    const run = runRef.current
    runRef.current = null
    try {
      const sessionToken = run ? await run : null
      if (!sessionToken) {
        return { ok: false, error: 'No game session. Score not saved.' }
      }
      const res = await fetch('/api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, sessionToken }),
      })
      const json = await res.json()

      if (!res.ok) {
        return { ok: false, error: json.error ?? 'Failed to save score.' }
      }

      return {
        ok: true,
        isNewPersonalBest: json.data.isNewPersonalBest,
        previousBest: json.data.previousBest,
      }
    } catch {
      return { ok: false, error: 'Network error. Score not saved.' }
    } finally {
      setSubmitting(false)
    }
  }

  return { startRun, submitScore, submitting }
}

// Request a server-issued gameplay session token
async function requestGameSession(gameKey: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/games/${gameKey}/session`, { method: 'POST' })
    if (!res.ok) return null
    const json = await res.json()
    return json.data.sessionToken
  } catch {
    return null
  }
}
