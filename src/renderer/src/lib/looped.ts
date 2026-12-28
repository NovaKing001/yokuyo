/** Lines that were looped, and are said again on another day without sound or graph. */
import type { Cue, LineText, LoopedEntry, Measure, TakeMeta, WordRange } from '@shared/types'
import type { TakeView } from '@/studio/controller'
import { dayKey, daysBack } from '@/progress/stats'
import { LUCK } from './loop'
import { rangeOf, type Spot } from './playlist'
import { LAPSE, PASS, STEPS } from './review'
import { pickText } from './wordgraph'

/** Rounds after which a line is worth asking again */
export const ENOUGH = 3
/** Words with fewer kana than this are left to the review of words. */
export const SHORTEST = 7
/** A check is one take, so ten are done in a few minutes. */
export const LINES_A_DAY = 10

const flat = (s: string) => s.replace(/\s+/g, '')
const near = (a: number, b: number) => Math.abs(a - b) < 0.05
/** Seconds a line without its old id may have moved: further off, the same words are said another time. */
const MOVED = 1

// ───────── which line it is ─────────
export interface LoopedLine {
  id: string
  spot: Spot
  /** how often it went well in a row */
  step: number
  /** midnight of the day it comes up; Infinity when it has stayed */
  due: number
  loopedAt: number
  dropped: boolean
  /** the last check */
  cold?: Measure & { at: number }
  /** takes from right after a loop, oldest first */
  graph: (Measure & { at: number })[]
}
const wait = (step: number) => STEPS[step] ?? Infinity
const inDays = (at: number, days: number) => (days === Infinity ? Infinity : daysBack(at, -days))

/** Follows from the log alone, like the standings of the words. */
export function loopedLines(log: LoopedEntry[]): LoopedLine[] {
  const out = new Map<string, LoopedLine>()
  for (const { line: id, looped, cold, graph, drop, at } of [...log].sort((a, b) => a.at - b.at)) {
    const l = out.get(id)
    if (looped) {
      // What was taken out, or has stayed for good, begins anew when it is looped again.
      if (!l || l.dropped || l.due === Infinity) out.set(id, { graph: [], ...l, id, spot: looped, step: 0, due: inDays(at, 1), loopedAt: at, dropped: false })
      // On the day of a loop it is still in the ear.
      else Object.assign(l, { spot: looped, loopedAt: at, due: Math.max(l.due, inDays(at, 1)) })
    } else if (!l) continue
    else if (drop) l.dropped = true
    else if (graph) l.graph.push({ ...graph, at })
    // Only the first try of a day counts.
    else if (cold && !(l.cold && dayKey(l.cold.at) === dayKey(at))) {
      l.step = cold.score >= PASS ? l.step + 1 : cold.score >= LAPSE ? l.step : 0
      l.due = inDays(at, wait(l.step))
      l.cold = { ...cold, at }
    }
  }
  return [...out.values()]
}

/** The same words at the same place of the same recording. */
export function sameLine(a: Spot, b: Spot): boolean {
  if (a.mediaId !== b.mediaId || flat(a.cueText) !== flat(b.cueText) || a.part?.text !== b.part?.text || (a.part && a.part.range.from !== b.part?.range.from)) return false
  return a.cueId === b.cueId || Math.abs(a.cueStart - b.cueStart) < MOVED
}
/** Where the line is now; -1 when it is gone, or no longer says the same. Unlike a loop, a grade needs exactly this line. */
export function lineNow(spot: Spot, cues: Cue[]): number {
  const same = (c: Cue) => flat(c.text) === flat(spot.cueText)
  const byId = cues.findIndex((c) => c.id === spot.cueId && same(c) && Math.abs(c.start - spot.cueStart) < 30)
  return byId >= 0 ? byId : cues.findIndex((c) => same(c) && Math.abs(c.start - spot.cueStart) < MOVED)
}
/** The picked words of it; null when they can't be told apart anymore. */
export const wordsNow = (text: LineText, part: NonNullable<Spot['part']>): WordRange | null =>
  part.range.to < text.tokens.length && pickText(text, part.range) === part.text ? part.range : rangeOf(text, part)

// ───────── when it comes up ─────────
/** `here`: whether the recording can be played. */
export function checksToday(lines: LoopedLine[], takes: TakeMeta[], here: (mediaId: string) => boolean, now = Date.now()): LoopedLine[] {
  const start = daysBack(now, 0)
  // Said right after the original today, it would not be from memory.
  const said = takes.filter((t) => t.createdAt >= start)
  const fresh = ({ mediaId, cueText, part }: Spot) => said.some((t) => t.mediaId === mediaId && (part ? flat(t.cueText).includes(flat(part.text)) : flat(t.cueText) === flat(cueText)))
  const done = lines.filter((l) => l.cold && l.cold.at >= start).length
  return lines
    .filter((l) => !l.dropped && l.due <= start && here(l.spot.mediaId) && !fresh(l.spot))
    .sort((a, b) => a.due - b.due || (a.cold?.score ?? 0) - (b.cold?.score ?? 0))
    .slice(0, Math.max(0, LINES_A_DAY - done))
}

// ───────── with the graph and without it ─────────
/** null when the take was graded in another way: a speaker's voice, or along with the original. */
export function measureOf({ result, cue, rate, alone }: Pick<TakeView, 'result' | 'cue' | 'rate' | 'alone'>): Measure | null {
  return result.problem || !alone ? null : { score: result.total, text: cue.text, start: cue.start, end: cue.end, rate, ...alone }
}
/** Two scores mean the same only for the same stretch of sound, at the same speed, under the same rules. */
export const comparable = (a: Measure, b: Measure): boolean =>
  flat(a.text) === flat(b.text) && near(a.start, b.start) && near(a.end, b.end) && near(a.rate, b.rate) && near(a.strictness, b.strictness) && a.song === b.song

/** The last take with the graph before this check that was graded the same way. */
export function withGraph({ spot, graph }: LoopedLine, cold: Measure & { at: number }, takes: TakeMeta[]): (Measure & { at: number }) | null {
  const saved = takes.flatMap((t) => (t.mediaId === spot.mediaId && t.mode === 'shadow' && !t.voice && t.alone
    ? [{ score: t.total, text: t.cueText, start: t.cueStart, end: t.cueEnd, rate: t.rate ?? 1, ...t.alone, at: t.createdAt }] : []))
  return [...saved, ...graph].filter((m) => m.at < cold.at && comparable(m, cold)).sort((a, b) => b.at - a.at)[0] ?? null
}
export function gap(graph: number, cold: number): string {
  const d = Math.round(cold) - Math.round(graph)
  return Math.abs(d) < LUCK ? 'About the same without it' : `${Math.abs(d)} points ${d > 0 ? 'higher' : 'lower'} without it`
}
