import type { Metadata } from 'next'
import { StuntPlaneGame } from '@/features/stunt-plane/stunt-plane-game'

export const metadata: Metadata = {
  title: 'Stunt Plane Challenge',
  description: 'Fly through rings, perform stunts, and rack up combo points in this 3D flying challenge!',
}

export default function StuntPlanePage() {
  return <StuntPlaneGame />
}
