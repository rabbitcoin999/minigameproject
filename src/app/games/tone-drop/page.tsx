import { ToneDropGame } from '@/features/tone-drop'
import { getGameConfig } from '@/config/games'

export const metadata = {
  title: 'Tone Drop',
  description: '6-lane rhythm game — tap notes in time with the beat!',
}

export default function ToneDropPage() {
  const gameConfig = getGameConfig('tone-drop')

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-950 via-violet-900 to-purple-950">
      <ToneDropGame />
    </div>
  )
}