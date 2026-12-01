import type { Metadata } from 'next'
import { SkyBrawlGame } from '@/features/sky-brawl/sky-brawl-game'

export const metadata: Metadata = {
  title: 'Sky Brawl',
  description: '2D aerial dogfight — shoot, slash and parry your way through endless waves of sky raiders!',
}

export default function SkyBrawlPage() {
  return <SkyBrawlGame />
}
