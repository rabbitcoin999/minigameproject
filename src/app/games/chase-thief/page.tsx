import type { Metadata } from 'next'
import { ChaseThiefGame } from '@/features/chase-thief/chase-thief-game'

export const metadata: Metadata = {
  title: 'Chase Thief',
  description: 'Catch the fleeing thief as many times as you can in 60 seconds.',
}

export default function ChaseThiefPage() {
  return <ChaseThiefGame />
}
