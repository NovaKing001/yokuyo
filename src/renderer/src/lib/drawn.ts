import type { Cue, DrawnLine } from '@shared/types'

const bare = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Whether `text` can be put together from these pieces, as a song whose syllables are drawn one by one. */
function madeOf(text: string, pieces: Set<string>): boolean {
  const upTo = [true]
  for (let i = 1; i <= text.length; i++) upTo[i] = [...pieces].some((p) => p.length <= i && upTo[i - p.length] && text.startsWith(p, i - p.length))
  return upTo[text.length]
}

/** Answers for any row of a subtitle whether the file draws it over the video at that time already. */
export class Drawn {
  private readonly lines: (DrawnLine & { bare: string })[]
  private readonly longest: number
  constructor(lines: DrawnLine[], offsetSec = 0) {
    this.lines = lines.map((l) => ({ ...l, start: l.start + offsetSec, end: l.end + offsetSec, bare: bare(l.text) })).filter((l) => l.bare).sort((a, b) => a.start - b.start)
    this.longest = this.lines.reduce((n, l) => Math.max(n, l.end - l.start), 0)
  }
  private during(start: number, end: number): Drawn['lines'] {
    let lo = 0
    let hi = this.lines.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.lines[mid].start < start - this.longest) lo = mid + 1
      else hi = mid
    }
    const out: Drawn['lines'] = []
    for (let i = lo; i < this.lines.length && this.lines[i].start < end; i++) if (this.lines[i].end > start) out.push(this.lines[i])
    return out
  }
  /** The rows that are left to show; '' when all of them are in the picture. */
  rest(cue: Cue): string {
    if (!this.lines.length) return cue.text
    const near = this.during(cue.start + 0.05, cue.end - 0.05)
    if (!near.length) return cue.text
    const whole = bare(cue.text)
    if (near.some((l) => l.bare === whole)) return ''
    const pieces = new Set(near.filter((l) => l.song).map((l) => l.bare))
    const isDrawn = (row: string): boolean => {
      const b = bare(row)
      return !b || near.some((l) => l.bare === b) || (b.length > 3 && madeOf(b, pieces))
    }
    return cue.text.split('\n').filter((row) => !isDrawn(row)).join('\n')
  }
}
