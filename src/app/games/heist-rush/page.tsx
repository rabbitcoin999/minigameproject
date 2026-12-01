import type { Metadata } from 'next'
import { HeistRushGame } from '@/features/heist-rush'

export const metadata: Metadata = {
  title: 'Heist Rush',
  description: 'Story-based bank heist — complete 5 mini-game stages as fast as you can!',
}

export default function HeistRushPage() {
  return <HeistRushGame />
}