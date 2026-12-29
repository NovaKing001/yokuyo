import { shifted } from '@shared/readings'
import type { Cue, LineText, MoraResult, MoraTiming, Recording, TakeMeta, WordRange } from '@shared/types'
import type { LineData, TakeView } from '@/studio/controller'
import { median, stRange } from './geometry'

/** Room around picked words, so that the first consonant and the end of the last vowel stay whole. */
const EDGE = 0.04

/** In order, inside the line, and without punctuation at either end; null when no spoken word is left. */
export function trimRange(text: LineText, range: WordRange): WordRange | null {
  const last = text.tokens.length - 1
  let from = Math.max(0, Math.min(range.from, range.to))
  let to = Math.min(last, Math.max(range.from, range.to))
  while (from <= to && !text.tokens[from].moraCount) from++
  while (to >= from && !text.tokens[to].moraCount) to--
  return from <= to ? { from, to } : null
}
export const sameRange = (a: WordRange | null | undefined, b: WordRange | null | undefined) => a?.from === b?.from && a?.to === b?.to
/** Does a take of `part` (or of the whole line) contain these words? */
export const covers = (part: WordRange | undefined, words: WordRange) => !part || (part.from <= words.from && part.to >= words.to)

/** First and one-past-last mora of the words. */
export function moraSpan(text: LineText, range: WordRange): [number, number] {
  const a = text.tokens[range.from]
  const b = text.tokens[range.to]
  return [a.moraStart, b.moraStart + b.moraCount]
}

/** The words as a line of their own. The accent marks stay those of the whole sentence. */
export function sliceText(text: LineText, range: WordRange): LineText {
  const [m0, m1] = moraSpan(text, range)
  const tokens = text.tokens.slice(range.from, range.to + 1).map((t) => ({ ...t, moraStart: t.moraStart - m0 }))
  return {
    text: tokens.map((t) => t.surface).join(''), tokens,
    morae: text.morae.slice(m0, m1).map((m) => ({ ...m, tokenIndex: m.tokenIndex - range.from })),
  }
}

/** Everything the stage and the grading need for just these words; null when the line has no such words. */
export function sliceLine(line: LineData, wanted: WordRange): LineData | null {
  const range = line.text && trimRange(line.text, wanted)
  if (!line.text || !range) return null
  const [m0, m1] = moraSpan(line.text, range)
  const timings = line.timings.slice(m0, m1)
  if (!timings.length || timings.length !== m1 - m0) return null
  // Neighbours often follow without a gap: never take more than a third of one along.
  const room = (gap: number, next?: MoraTiming) => Math.min(EDGE, Math.max(0, gap) + (next ? (next.end - next.start) / 3 : EDGE))
  const before = line.timings[m0 - 1]
  const after = line.timings[m1]
  const last = timings[timings.length - 1]
  const start = Math.max(line.cue.start, timings[0].start - room(before ? timings[0].start - before.end : 0, before))
  const end = Math.max(start + 0.05, Math.min(line.cue.end, last.end + room(after ? after.start - last.end : 0, after)))
  const text = sliceText(line.text, range)
  const cut = line.points.filter((p) => p.t >= start && p.t <= end)
  const heard = cut.flatMap((p) => (p.st === null ? [] : [p.st]))
  // On its own a word is spoken around the speaker's middle, wherever it sat in the sentence.
  const shift = heard.length ? median(heard) : 0
  const points = cut.map((p) => ({ t: p.t, st: p.st === null ? null : p.st - shift }))
  const words = line.cue.words?.filter((w) => w.start >= start - 0.1 && w.start < end)
  const from = line.text.tokens.slice(0, range.from).reduce((n, t) => n + t.surface.length, 0)
  const readings = shifted(line.cue.readings, from, text.text)
  const cue: Cue = { ...line.cue, start, end, text: text.text, words: words?.length ? words : undefined, readings: readings.length ? readings : undefined }
  return {
    cue, text, kana: line.kana.slice(m0, m1), timings, points, heights: line.heights.slice(m0, m1).map((h) => h - shift),
    centreHz: line.centreHz * 2 ** (shift / 12), voiced: heard.length > 0, range: stRange([points]), settled: line.settled,
  }
}

type Placed = Pick<TakeView, 'line' | 'result' | 'offset' | 'rate' | 'part'>
/** Where one kana sits in the recording; estimated from the line's own clock when the grading did not say. */
export function moraInTake(view: Placed, i: number): { from: number; to: number } | null {
  const m = view.result.morae[i]
  const t = view.line.timings[i]
  if (m?.takeStart !== undefined && m.takeEnd !== undefined && m.takeEnd > m.takeStart) return { from: m.takeStart, to: m.takeEnd }
  if (!t) return null
  const from = view.offset + (t.start - view.line.cue.start + (m?.deltaSec ?? 0)) / view.rate
  return { from, to: from + (t.end - t.start) / view.rate }
}
/** Where the words sit in the recording; range counts tokens of the whole line. Null when none of them was heard. */
export function wordsInTake(view: Placed, range: WordRange): { from: number; to: number } | null {
  const { text } = view.line
  if (!text || !covers(view.part, range)) return null
  const base = view.part?.from ?? 0
  const [a, b] = moraSpan(text, { from: range.from - base, to: range.to - base })
  const own = view.result.morae.slice(a, b).filter((m) => m.verdict !== 'missed')
  if (!own.length) return null
  const exact = own.filter((m) => m.takeStart !== undefined && m.takeEnd !== undefined)
  if (exact.length) return { from: Math.min(...exact.map((m) => m.takeStart!)), to: Math.max(...exact.map((m) => m.takeEnd!)) }
  const first = moraInTake(view, own[0].index)
  const last = moraInTake(view, own[own.length - 1].index)
  return first && last && last.to > first.from ? { from: first.from, to: last.to } : null
}

/** Turns a moment of the recording into the matching moment of the original, kana by kana; null without places to go by. */
export function takeToLine(timings: MoraTiming[], morae: MoraResult[], rate: number): ((sec: number) => number) | null {
  const at: [number, number][] = []
  for (const m of morae) {
    const t = timings[m.index]
    if (!t || m.takeStart === undefined || m.takeEnd === undefined) continue
    for (const [x, y] of [[m.takeStart, t.start], [m.takeEnd, t.end]] as [number, number][]) {
      const p = at[at.length - 1]
      if (!p || (x > p[0] && y >= p[1])) at.push([x, y])
    }
  }
  if (at.length < 2) return null
  return (sec) => {
    const last = at[at.length - 1]
    if (sec <= at[0][0]) return at[0][1] + (sec - at[0][0]) * rate
    if (sec >= last[0]) return last[1] + (sec - last[0]) * rate
    const i = at.findIndex((p) => p[0] > sec)
    const [x0, y0] = at[i - 1]
    const [x1, y1] = at[i]
    return y0 + ((sec - x0) / (x1 - x0)) * (y1 - y0)
  }
}

/** Is the learner done? All in seconds: since the first sound, of silence now, and as long as the original takes. */
export function isFinished(o: { spoken: number; quiet: number; lineSec: number; longestPause: number; words: boolean }): boolean {
  // Someone who speaks slowly also pauses longer than the original does in the middle of the line.
  const patience = o.spoken < o.lineSec * 0.95 ? Math.max(1.2, o.longestPause * 1.8 + 0.4) : 0.8
  // A single word can easily take a learner three or four times as long, so there the silence decides.
  return o.quiet > patience || o.spoken > (o.words ? o.lineSec * 4 + 2.5 : o.lineSec * 1.8 + 1.5)
}

/** Saved recordings that contain these words as the line reads now, newest first. */
export function takesWith(history: TakeMeta[], cue: Cue, text: LineText, range: WordRange): TakeMeta[] {
  return history.filter((t) => {
    if (t.cueId !== cue.id || !t.audioUrl || !covers(t.part, range)) return false
    if (!t.part) return t.cueText === cue.text
    return t.part.to < text.tokens.length && t.cueText === sliceText(text, t.part).text
  })
}

/** Reads a kept recording: 16-bit PCM, first channel. */
export function decodeWav(bytes: ArrayBuffer): Recording {
  const v = new DataView(bytes)
  const tag = (o: number) => (o + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)) : '')
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('This recording is damaged.')
  let sampleRate = 0
  let channels = 1
  for (let at = 12; at + 8 <= v.byteLength;) {
    const size = v.getUint32(at + 4, true)
    if (tag(at) === 'fmt ' && at + 24 <= v.byteLength) {
      if (v.getUint16(at + 8, true) !== 1 || v.getUint16(at + 22, true) !== 16) break
      channels = Math.max(1, v.getUint16(at + 10, true))
      sampleRate = v.getUint32(at + 12, true)
    }
    if (tag(at) === 'data' && sampleRate) {
      const n = Math.floor(Math.min(size, v.byteLength - at - 8) / 2 / channels)
      const samples = new Float32Array(n)
      let peak = 0
      for (let i = 0; i < n; i++) {
        samples[i] = v.getInt16(at + 8 + i * 2 * channels, true) / 32768
        peak = Math.max(peak, Math.abs(samples[i]))
      }
      return { samples, sampleRate, durationSec: n / sampleRate, peak }
    }
    at += 8 + size + (size & 1)
  }
  throw new Error('This recording is damaged.')
}
