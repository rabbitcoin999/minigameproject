import type { Metadata } from 'next'
import { ToneDropGame } from '@/features/tone-drop'

export const metadata: Metadata = {
  title: 'Tone Drop',
  description: '6-lane rhythm game — tap notes in time with the beat!',
}

export default function ToneDropPage() {
  return <ToneDropGame />
}