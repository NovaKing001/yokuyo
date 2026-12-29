import type { Settings, WatchPlay } from '@shared/types'

export const PLAY: { value: WatchPlay; label: string; tip: string }[] = [
  { value: 'through', label: 'Straight through', tip: 'Plays like any video' },
  { value: 'pause', label: 'Stop after each line', tip: 'Play goes on to the next one' },
  { value: 'skip', label: 'Skip the gaps', tip: 'Jumps over the parts where nobody speaks' },
]

/** What .ass subtitles draw over the video in their own look. */
export const SIGNS: { value: Settings['watchSigns']; label: string }[] = [
  { value: 'all', label: 'As the subtitles draw them' }, { value: 'signs', label: 'Only the signs' }, { value: 'off', label: 'Don’t show them' },
]
