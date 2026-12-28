/** The loop playlist: which lines are in it, and where they are now. */
import type { Cue, LineText, MediaItem, PlaylistLine, TakeMeta, WordRange } from '@shared/types'
import { pickText } from './wordgraph'
import { sameRange } from './words'

export type Spot = Pick<PlaylistLine, 'mediaId' | 'cueId' | 'cueText' | 'cueStart' | 'cueEnd' | 'part'>
export const sameSpot = (a: Pick<Spot, 'mediaId' | 'cueId' | 'part'>, b: Pick<Spot, 'mediaId' | 'cueId' | 'part'>): boolean =>
  a.mediaId === b.mediaId && a.cueId === b.cueId && sameRange(a.part?.range, b.part?.range)

/** At or above this a line needs no extra rounds. */
export const FINE = 85
export interface WeakLine extends Spot { score: number }
/** The lines with the lowest scores, worst first. The last three takes of a line count, the newest most. */
export function weakLines(takes: TakeMeta[], items: Pick<MediaItem, 'id' | 'missing'>[], most: number): WeakLine[] {
  const here = new Set(items.filter((i) => !i.missing).map((i) => i.id))
  const byLine = new Map<string, TakeMeta[]>()
  // A word on its own says little about the line it is from.
  for (const t of [...takes].sort((a, b) => b.createdAt - a.createdAt)) {
    if (t.part || !t.cueText.trim() || !here.has(t.mediaId)) continue
    const key = `${t.mediaId}/${t.cueId}`
    const list = byLine.get(key)
    if (list) list.push(t)
    else byLine.set(key, [t])
  }
  return [...byLine.values()].map((list): WeakLine => {
    const last = list.slice(0, 3)
    const weight = last.map((_, i) => 0.6 ** i)
    const { mediaId, cueId, cueText, cueStart, cueEnd } = list[0]
    return { mediaId, cueId, cueText, cueStart, cueEnd, score: last.reduce((a, t, i) => a + t.total * weight[i], 0) / weight.reduce((a, b) => a + b, 0) }
  }).filter((l) => l.score < FINE).sort((a, b) => a.score - b.score).slice(0, most)
}

const flat = (s: string) => s.replace(/\s+/g, '')
/** Finds a line again after the subtitles were edited; -1 when it is gone. */
export function cueOf(line: Spot, cues: Cue[]): number {
  const words = flat(line.part?.text ?? line.cueText)
  const near = (c: Cue) => c.start < line.cueEnd && c.end > line.cueStart
  const byId = cues.findIndex((c) => c.id === line.cueId)
  // Its text may have been corrected, but picked words have to be in it still.
  if (byId >= 0 && (line.part ? flat(cues[byId].text).includes(words) : cues[byId].text === line.cueText || near(cues[byId]))) return byId
  const same = cues.findIndex((c) => c.text === line.cueText && Math.abs(c.start - line.cueStart) < 30)
  if (same >= 0) return same
  // It was split or joined: the line that has all of it now
  return cues.findIndex((c) => near(c) && flat(c.text).includes(words))
}
/** Where the picked words are in the line as it reads now. */
export function rangeOf(text: LineText, part: NonNullable<Spot['part']>): WordRange | null {
  if (part.range.to < text.tokens.length && pickText(text, part.range) === part.text) return part.range
  for (let from = 0; from < text.tokens.length; from++) {
    for (let to = from; to < text.tokens.length; to++) {
      const said = pickText(text, { from, to })
      if (said === part.text) return { from, to }
      if (said.length > part.text.length) break
    }
  }
  return null
}

/** Seconds that a list takes. */
export function listLength(lines: Pick<Spot, 'cueStart' | 'cueEnd'>[], rounds: number, pause: number, rate: number): number {
  return lines.reduce((sum, l) => sum + ((l.cueEnd - l.cueStart) / Math.max(0.1, rate) + pause) * rounds, 0)
}
/** The line `by` places on. At either end it goes round when the list repeats; null when there is none. */
export function stepIn(at: number, by: 1 | -1, count: number, round: boolean): number | null {
  const next = at + by
  if (next >= 0 && next < count) return next
  return round && count ? (next + count) % count : null
}
export function move<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}
