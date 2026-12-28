import type { WatchPlay } from '@shared/types'

export const PLAY: { value: WatchPlay; label: string; tip: string }[] = [
  { value: 'through', label: 'Straight through', tip: 'Plays like any video' },
  { value: 'pause', label: 'Stop after each line', tip: 'Play goes on to the next one' },
  { value: 'skip', label: 'Skip the gaps', tip: 'Jumps over the parts where nobody speaks' },
]
