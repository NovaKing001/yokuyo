import type { CurvePoint, LineText, MoraResult, MoraTiming, TakeMeta, WordRange } from '@shared/types'
import { lowerBound, median } from './geometry'

/** One spoken word of the line: its token, and the run of kana it covers. Punctuation is left out. */
export interface GraphWord { token: number; text: string; from: number; count: number }
export function wordsOf(text: LineText): GraphWord[] {
  return text.tokens.flatMap((t, token) => (t.moraCount ? [{ token, text: t.surface, from: t.moraStart, count: t.moraCount }] : []))
}

// ───────── picking words ─────────
export const inRange = (r: WordRange | null | undefined, token: number) => !!r && token >= r.from && token <= r.to
/** Shift and click: the pick grows to the word, or ends at it when it is already inside. */
export function extendPick(pick: WordRange | null, token: number): WordRange {
  if (!pick) return { from: token, to: token }
  return token < pick.from ? { from: token, to: pick.to } : { from: pick.from, to: token }
}
export const spanOf = (a: number, b: number): WordRange => ({ from: Math.min(a, b), to: Math.max(a, b) })
/** The kana a run of words covers; null when it has none or does not belong to this line. */
export function pickMorae(text: LineText, r: WordRange): { from: number; count: number } | null {
  const own = text.tokens.slice(r.from, r.to + 1).filter((t) => t.moraCount)
  if (!own.length) return null
  const last = own[own.length - 1]
  return { from: own[0].moraStart, count: last.moraStart + last.moraCount - own[0].moraStart }
}
export function pickText(text: LineText, r: WordRange): string {
  return text.tokens.slice(r.from, r.to + 1).map((t) => t.surface).join('').replace(/^[\s、。，．,.!?！？…]+|[\s、。，．,.!?！？…]+$/g, '')
}
export const pickCount = (text: LineText, r: WordRange) => text.tokens.slice(r.from, r.to + 1).filter((t) => t.moraCount).length

// ───────── heights ─────────
/** The original's height for each kana, null where it has no pitch of its own. */
export function originalHeights(points: CurvePoint[], timings: MoraTiming[], heights: number[]): (number | null)[] {
  return timings.map(({ start, end }, i) => {
    let all = 0
    let voiced = 0
    for (let k = lowerBound(points, start); k < points.length && points[k].t <= end; k++) { all++; if (points[k].st !== null) voiced++ }
    // A point or two at the edge are the tail of the kana before.
    return voiced && (voiced >= 3 || voiced >= all * 0.35) ? heights[i] ?? null : null
  })
}
/** Saved takes of the whole line whose kana are the ones on screen; an edited line starts afresh. */
export function wholeTakes(history: TakeMeta[], cueId: string, kana: string[]): TakeMeta[] {
  return history.filter((t) => t.cueId === cueId && !t.part && t.morae.length === kana.length && t.morae.every((m, i) => m.kana === kana[i]))
}
export type Delta = number | undefined
/** The middle of all takes, kana by kana. */
export function medianDeltas(takes: Pick<TakeMeta, 'morae'>[], n: number): Delta[] {
  return Array.from({ length: n }, (_, i) => {
    const seen = takes.flatMap((t) => { const d = t.morae[i]?.deltaSt; return d === undefined ? [] : [d] })
    return seen.length ? median(seen) : undefined
  })
}
/** Lays the results of a few practised words into the whole line. */
export function placeMorae(morae: MoraResult[], first: number, n: number): (MoraResult | undefined)[] {
  const out: (MoraResult | undefined)[] = Array(n).fill(undefined)
  for (const m of morae) if (first + m.index < n) out[first + m.index] = m
  return out
}
/** `own`: heights where the original has none, already on the graph's scale */
export const yourHeights = (original: (number | null)[], deltas: Delta[], own: Delta[] = []): (number | null)[] =>
  original.map((o, i) => (o !== null && deltas[i] !== undefined ? o + deltas[i] : own[i] ?? null))

/** Runs of neighbouring kana that both have a height; a kana without one leaves a gap. */
export function segments(values: (number | null)[]): number[][] {
  const out: number[][] = []
  values.forEach((v, i) => {
    if (v === null) return
    if (i && values[i - 1] !== null) out[out.length - 1].push(i)
    else out.push([i])
  })
  return out
}
/** Semitone range with a little air, and gridlines at whole steps that stay readable at this height. */
export function graphScale(series: (number | null)[][], px: number): { lo: number; hi: number; ticks: number[] } {
  const v = series.flat().filter((x): x is number => x !== null)
  let lo = v.length ? Math.min(...v) - 0.8 : -4
  let hi = v.length ? Math.max(...v) + 0.8 : 4
  const grow = 8 - (hi - lo)
  if (grow > 0) { lo -= grow / 2; hi += grow / 2 }
  const step = [1, 2, 4, 6, 12].find((s) => (px / (hi - lo)) * s >= 26) ?? 12
  const ticks: number[] = []
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t + 0)
  return { lo, hi, ticks }
}

// ───────── in words ─────────
export function describeMora(kana: string, m: MoraResult | undefined): string {
  if (!m) return kana
  const st = m.deltaSt === undefined ? null : Math.abs(m.deltaSt).toFixed(1)
  const ms = m.deltaSec === undefined ? null : Math.round(Math.abs(m.deltaSec) * 1000)
  // Without a pitch on both sides there is nothing to say about its height, only about the sound.
  if (m.noPitch && m.verdict !== 'missed') {
    const why = m.noPitch === 'original' ? 'the original has no pitch here, so only the sound counts' : 'your voice has no clear pitch here, so the melody was not compared'
    return `${m.verdict === 'great' ? 'Sounds right' : m.verdict === 'ok' ? 'Sounds close' : 'Heard, but not clearly enough to grade'}: ${why}`
  }
  switch (m.verdict) {
    case 'great': return 'Matches the original'
    case 'ok': return 'Close to the original'
    case 'high': return st ? `${st} semitones too high` : 'Too high'
    case 'low': return st ? `${st} semitones too low` : 'Too low'
    case 'early': return ms ? `${ms} ms too early` : 'Too early'
    case 'late': return ms ? `${ms} ms too late` : 'Too late'
    case 'missed': return 'Not heard in your recording'
    case 'unscored': return 'Not graded: the original has no clear pitch here'
  }
}
/** For saved takes, which keep the height but not the verdict. */
export function describeDelta(original: number | null, delta: Delta, usually: boolean): string {
  if (original === null) return 'The original has no clear pitch here'
  if (delta === undefined) return usually ? 'Not heard in your takes' : 'Not heard in your recording'
  const st = Math.abs(delta).toFixed(1)
  if (Math.abs(delta) < 0.5) return usually ? 'Usually matches the original' : 'Matches the original'
  return `${usually ? 'Usually ' : ''}${st} semitones too ${delta > 0 ? 'high' : 'low'}`
}
export const signed = (v: number) => { const s = Math.abs(v).toFixed(1); return s === '0.0' ? '0' : `${v > 0 ? '+' : '−'}${s}` }
