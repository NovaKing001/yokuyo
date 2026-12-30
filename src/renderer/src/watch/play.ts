import type { Settings, WatchPlay } from '@shared/types'

/** The ways to play as they are offered: the pause for certain words is one of them, though it is a setting of its own. */
export type PlayWay = WatchPlay | 'words'
type Ways = Pick<Settings, 'watchPlay' | 'watchStop'>
export const wayOf = (s: Ways): PlayWay => (s.watchStop ? 'words' : s.watchPlay)
/** What to set for one. Gaps can be skipped with the pause for words as well, but only when that is asked for. */
export const playWay = (way: PlayWay): Ways => (way === 'words' ? { watchStop: true, watchPlay: 'through' } : { watchStop: false, watchPlay: way })
/** What the player does by itself apart from that pause: where only certain lines count, not every line does. */
export const playOf = (s: Ways): WatchPlay => (s.watchStop && s.watchPlay === 'pause' ? 'through' : s.watchPlay)

export const PLAY: { value: PlayWay; label: string; tip: string }[] = [
  { value: 'through', label: 'Straight through', tip: 'Plays like any video' },
  { value: 'pause', label: 'Stop after each line', tip: 'Play goes on to the next one' },
  { value: 'words', label: 'Pause for certain words', tip: 'After lines with words you don’t know well yet, for example' },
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
