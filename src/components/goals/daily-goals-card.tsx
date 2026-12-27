'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Card, CardHeader, CardBody } from '@/components/ui/card'
import type { DailyGoalView } from '@/types/api'

function formatTarget(goal: DailyGoalView): string {
  if (goal.metricType === 'completion_time' || goal.gameKey === 'racing') {
    return `${Math.round(goal.targetScore / 1000)}s`
  }
  if (goal.gameKey === 'reaction') return `${goal.targetScore} ms`
  if (goal.gameKey === 'runner') return `${goal.targetScore} m`
  if (goal.gameKey === 'chase-thief') return `${goal.targetScore} catches`
  return `${goal.targetScore} pts`
}

function goalLabel(goal: DailyGoalView): string {
  if (goal.metricType === 'completion_time') {
    return `Finish in ${formatTarget(goal)} or less`
  }
  if (goal.gameKey === 'chase-thief') return `Catch the thief ${goal.targetScore} times`
  if (goal.lowerIsBetter) return `Score under ${formatTarget(goal)}`
  return `Score ${formatTarget(goal)} or more`
}

export function DailyGoalsCard({ isLoggedIn }: { isLoggedIn: boolean }) {
  const [goals, setGoals] = useState<DailyGoalView[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isLoggedIn) {
      setLoading(false)
      return
    }

    fetch('/api/goals/daily')
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => {
        if (json?.data?.goals) setGoals(json.data.goals)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [isLoggedIn])

  return (
    <Card>
      <CardHeader
        title="🎯 Daily Goals"
        subtitle={
          isLoggedIn
            ? 'Complete all 3 to earn bragging rights!'
            : 'Log in to get your daily goals'
        }
      />
      <CardBody>
        {!isLoggedIn ? (
          <p className="py-6 text-center text-sm text-dark-500">
            <Link href="/login" className="text-primary-400 hover:text-primary-300">
              Log in
            </Link>{' '}
            to see today&apos;s goals
          </p>
        ) : loading ? (
          <p className="py-4 text-center text-sm text-dark-500">Loading goals…</p>
        ) : goals.length === 0 ? (
          <p className="py-6 text-center text-sm text-dark-500">No goals available today.</p>
        ) : (
          <ul className="space-y-2">
            {goals.map((goal) => (
              <li
                key={goal.goalId}
                className={`flex items-center justify-between gap-4 rounded-lg px-4 py-2.5 ${
                  goal.completed
                    ? 'border border-green-500/30 bg-green-500/10'
                    : 'bg-dark-800/60'
                }`}
              >
                <Link
                  href={`/games/${goal.gameKey}`}
                  className="flex items-center gap-2 font-medium text-white hover:text-primary-300"
                >
                  <span>{goal.gameIcon}</span>
                  <span>{goal.gameName}</span>
                  <span className="text-sm text-dark-400">— {goalLabel(goal)}</span>
                </Link>
                <span
                  className={`shrink-0 text-sm font-semibold ${
                    goal.completed ? 'text-green-400' : 'text-dark-500'
                  }`}
                >
                  {goal.completed ? '✓ Done' : '○ Pending'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}
