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

/** Several things can keep the video waiting at once. It goes on when the last of them lets go, and only if one of them stopped it. */
export class Holds {
  private readonly by = new Set<string>()
  private stopped = false
  /** true when the video has to stop for it */
  add(who: string, playing: boolean): boolean { this.by.add(who); if (playing) this.stopped = true; return playing }
  /** true when the video goes on */
  drop(who: string): boolean { this.by.delete(who); return this.stopped && !this.by.size }
  /** Somebody played or stopped it by hand. */
  clear(): void { this.by.clear(); this.stopped = false }
}
