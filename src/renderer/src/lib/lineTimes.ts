import type { Cue, WatchPlay } from '@shared/types'

/** Last cue that has started by t; -1 before the first. */
export function cueAt(cues: Cue[], t: number): number {
  let lo = 0
  let hi = cues.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** What stands in the second track while this line is said. */
export function textDuring(list: Cue[], cue: Cue): string {
  const out: string[] = []
  for (let i = Math.max(0, cueAt(list, cue.start) - 1); i < list.length && list[i].start < cue.end; i++) {
    const overlap = Math.min(cue.end, list[i].end) - Math.max(cue.start, list[i].start)
    if (overlap > 0.4 * Math.min(cue.end - cue.start, list[i].end - list[i].start)) out.push(list[i].text)
  }
  return out.join(' ').replace(/\s*\n\s*/g, ' ')
}

/** Where to stop after a line: a breath after it, but never inside the next one. */
export const stopAfter = (cues: Cue[], i: number): number => {
  const { end } = cues[i]
  const next = cues[i + 1]?.start ?? Infinity
  return next > end ? Math.min(end + 0.15, Math.max(end, next - 0.05)) : end
}

/** Silence shorter than this is watched, not jumped over. */
const GAP = 2
/** What the player does by itself at a moment while it runs; `stopped`: the line it stopped after last. */
export function nextMove(play: WatchPlay, cues: Cue[], t: number, before: number, stopped: string | null, /** lines to stop after however it plays */ stops?: (cue: Cue) => boolean): { pause: number } | { seek: number } | null {
  const i = cueAt(cues, t)
  if (play === 'pause' || stops) {
    // Asked about 25 times a second, so the end of a line lies between the last look and this one.
    for (let k = Math.max(0, cueAt(cues, before)); k <= i; k++) {
      const at = stopAfter(cues, k)
      if (cues[k].id !== stopped && before < at && t >= at && t - before < 1 && (play === 'pause' || stops!(cues[k]))) return { pause: k }
    }
  }
  if (play === 'skip') {
    const next = cues[i + 1]
    const spoken = i >= 0 ? Math.max(...cues.slice(Math.max(0, i - 2), i + 1).map((c) => c.end)) : 0
    if (next && t > spoken + 0.4 && next.start - t > GAP) return { seek: next.start - 0.5 }
  }
  return null
}
