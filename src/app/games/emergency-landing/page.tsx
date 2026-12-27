import type { Metadata } from 'next'
import { EmergencyLandingGame } from '@/features/emergency-landing/emergency-landing-game'

export const metadata: Metadata = {
  title: 'Emergency Landing',
  description:
    'Fly the final approach through gusting crosswinds and touch down on the runway centerline. Press V or click the cockpit button to switch to first‑person view.',
}

export default function EmergencyLandingPage() {
  return (
    <>
      <EmergencyLandingGame />
      <p className="mt-4 text-center text-sm text-dark-400">
        <kbd>V</kbd> — toggle chase/cockpit view | button above the best‑score area
      </p>
    </>
  )
}
