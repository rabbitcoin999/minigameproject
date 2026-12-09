import { getSession } from '@/lib/auth/session'
import { getOrCreateDailyGoals } from '@/lib/database/goals'
import {
  apiSuccess,
  serverErrorResponse,
  unauthorizedResponse,
} from '@/lib/api/response'

export async function GET() {
  try {
    const session = await getSession()
    if (!session) {
      return unauthorizedResponse('You must be logged in to view daily goals.')
    }

    const goals = await getOrCreateDailyGoals(session.playerId)
    return apiSuccess({ goals })
  } catch (err) {
    console.error('Daily goals error:', err)
    return serverErrorResponse('Failed to load daily goals. Please try again.')
  }
}
