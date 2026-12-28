/**
 * とる or とおる? Tells which word of a sound pair was said, going by how long its beats are.
 *
 * The recording is laid out twice, once with the kana of the short word and once with those of the long one.
 * What counts is the difference from recordings of the same two words by others, not the bare length: a long
 * vowel before a consonant and one at the end of a word are not equally long. The weights were fitted on
 * recordings of real people only; the synthetic voice may not be used for that.
 */
import type { LineText, PairKind, PairMeasure, PairVerdict, PitchTrack } from '@shared/types'
import { alignLine } from './align'
import { clamp } from './dsp'
import { cls, NCLASS, phoneMap } from './phones'

const asLine = (kana: string[]): LineText => ({
  text: kana.join(''), morae: kana.map((k) => ({ kana: k, tokenIndex: 0 })),
  tokens: [{ surface: kana.join(''), reading: kana.join(''), furigana: [], pos: '名詞', moraStart: 0, moraCount: kana.length }],
})
/** The kana that only the long word has. */
export function extraKana(short: string[], long: string[]): number {
  let c = 0
  while (c < short.length && short[c] === long[c]) c++
  return Math.max(1, c)
}

/** `track` and `samples` (16 kHz) start at the same moment. */
export function measurePair(samples: Float32Array, track: PitchTrack, short: string[], long: string[], kind: PairKind): PairMeasure {
  const sec = samples.length / 16000, map = phoneMap(track, 0, sec, samples)
  const A = alignLine(asLine(short), map), B = alignLine(asLine(long), map), c = extraKana(short, long)
  const len = (t: { start: number; end: number }) => Math.max(0.008, t.end - t.start)
  const a = A.timings.map(len), b = B.timings.map(len)
  // How much the extra kana sounds like what it should be: a silence for っ, a hum for ん.
  const frame = sec / map.frames, from = Math.round(B.timings[c].start / frame), to = Math.max(from + 1, Math.round(B.timings[c].end / frame)), want = cls(kind === 'n' ? 'N' : kind === 'stop' ? 'cl' : 'sil')
  let like = 0
  for (let i = from; i < to; i++) like += map.p[Math.min(i, map.frames - 1) * NCLASS + want] / (to - from)
  return { x: lengths(a, b, c, 1, 4 * clamp(B.fit - A.fit, -0.5, 0.7), 4 * like), long: b, short: a, at: c }
}
const sum = (v: number[]): number => v.reduce((x, y) => x + y, 0)
/** The numbers of a measure; `slow` is how much longer than usual this voice takes for everything. */
function lengths(short: number[], long: number[], c: number, slow: number, fit: number, like: number): number[] {
  const a = short.map((v) => v / slow), b = long.map((v) => v / slow), both = b[c - 1] + b[c], restB = sum(b) - both, restA = sum(a) - a[c - 1]
  return [Math.log(both), Math.log(sum(b)), Math.log(b[c] + 0.03), Math.log(a[c - 1]), fit, like, Math.log(both / (restB + 0.08)), Math.log(a[c - 1] / (restA + 0.08))]
}

/**
 * How slowly a word was said, as the logarithm of a ratio, going by the kana that both words of the pair share;
 * `short` and `long` are the lengths of the kana in the original recordings. Undefined when hardly anything is left to compare.
 */
export function paceOf(m: PairMeasure, short: number[], long: number[]): number | undefined {
  const { at: c } = m, all: number[] = []
  for (const [own, ref, skip] of [[m.short, short, [c - 1]], [m.long, long, [c - 1, c]]] as const) {
    const rest = (v: number[]) => v.reduce((s, x, i) => (skip.includes(i as never) ? s : s + Math.max(0.008, x)), 0)
    if (rest(ref) > 0.08) all.push(Math.log(Math.max(0.05, rest(own)) / rest(ref)))
  }
  return all.length ? sum(all) / all.length : undefined
}

/** Per kind: weight of each number of a measure, after taking away the middle of the pair. */
export const TRAINED: Record<PairKind, { w: number[]; bias: number }> = {
  long: { w: [1.233, 1.206, 3.447, 1.426, 0.681, 1.139, 1.494, 1.608], bias: -0.021 },
  stop: { w: [1.193, 2.175, 1.289, 0.43, 0.306, 0.474, 0.678, -0.58], bias: -0.128 },
  n: { w: [1.764, 2.465, 1.183, 0.277, 0.372, 0.346, 1.28, 0.411], bias: -0.163 },
}
/** How sure it must be before it says anything: between these it could be either. */
export const SURE = 0.75
export function judgePair(m: PairMeasure, mid: number[], kind: PairKind, paces: number[] = []): { long: number; verdict: PairVerdict } {
  // One word says little about the pace, so a single one is only partly believed, and small differences are chance.
  const pace = paces.reduce((s, p) => s + p, 0) / (paces.length + 0.4), slow = Math.abs(pace) < 0.08 ? 1 : Math.exp(clamp(pace, -0.5, 0.7))
  const x = slow === 1 ? m.x : lengths(m.short, m.long, m.at, slow, m.x[4], m.x[5])
  const { w, bias } = TRAINED[kind], z = x.reduce((s, v, i) => s + (v - mid[i]) * w[i], bias), long = 1 / (1 + Math.exp(-z))
  return { long, verdict: long >= SURE ? 'long' : long <= 1 - SURE ? 'short' : 'between' }
}
