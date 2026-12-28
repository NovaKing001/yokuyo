/**
 * Where does the pitch fall in a word that was just said? 雨 falls after あ, 飴 never does.
 *
 * The melody of the word is read at four points in each kana and held against the average melody of each accent, however
 * lively or timid the voice is. The averages and their spread come from 5,300 single words recorded by Kanji alive
 * (CC BY 4.0), men and women; the synthetic voice may not be used for that. Words of two to four kana, が included.
 */
import type { CurvePoint, LineText, MoraTiming, PitchTrack, SpokenMelody } from '@shared/types'
import model from './accent-model.json'
import { alignLine } from './align'
import { clamp } from './dsp'
import { phoneMap } from './phones'
import { semitoneFrames } from './track'

const POINTS = 4
const MODEL = model as Record<string, { mean: number[][]; inverse: number[][] }>
export const SHORTEST = 2
export const LONGEST = 4
/** Under this the kana don't fit the sound: another word was said. One right word in 150 is lost, three wrong ones in four are caught. */
const FITS = 0

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const centred = (v: number[]) => { const m = mean(v); return v.map((x) => x - m) }

/** The curve at four points in each kana, around its own middle; null with too little voice. */
export function readMelody(points: CurvePoint[], times: MoraTiming[]): number[] | null {
  if (!times.length) return null
  const from = times[0].start, to = times[times.length - 1].end
  const seen = points.filter((p): p is { t: number; st: number } => p.st !== null && p.t >= from && p.t <= to)
  if (seen.length < 6) return null
  let i = 0
  return centred(times.flatMap(({ start, end }) => Array.from({ length: POINTS }, (_, k) => {
    const t = start + ((end - start) * (k + 0.5)) / POINTS
    while (i < seen.length && seen[i].t <= t) i++
    const a = seen[i - 1], b = seen[i]
    return !a ? b.st : !b ? a.st : a.st + ((b.st - a.st) * (t - a.t)) / (b.t - a.t)
  })))
}

/** `samples` (16 kHz) and `track` start at the same moment. Null when there is no voice in them. */
export function measureMelody(samples: Float32Array, track: PitchTrack, kana: string[]): SpokenMelody | null {
  const line: LineText = {
    text: kana.join(''), morae: kana.map((k) => ({ kana: k, tokenIndex: 0 })),
    tokens: [{ surface: kana.join(''), reading: kana.join(''), furigana: [], pos: '名詞', moraStart: 0, moraCount: kana.length }],
  }
  const { timings, fit } = alignLine(line, phoneMap(track, 0, samples.length / 16000, samples))
  const points = Array.from(semitoneFrames(track), (v, i) => ({ t: track.startSec + i * track.hopSec, st: Number.isNaN(v) ? null : v }))
  const heights = readMelody(points, timings)
  if (!heights) return points.filter((p) => p.st !== null).length < 6 ? null : { heights: [], fits: false }
  return { heights, fits: fit >= FITS }
}
/** The same for `count` kana inside a whole sentence that was just said, `from` being the first of them. The sentence as a whole has to fit. */
export function measureInLine(samples: Float32Array, track: PitchTrack, line: LineText, from: number, count: number): SpokenMelody | null {
  const { timings, fit } = alignLine(line, phoneMap(track, 0, samples.length / 16000, samples))
  const points = Array.from(semitoneFrames(track), (v, i) => ({ t: track.startSec + i * track.hopSec, st: Number.isNaN(v) ? null : v }))
  if (points.filter((p) => p.st !== null).length < 6) return null
  const heights = readMelody(points, timings.slice(from, from + count))
  return { heights: heights ?? [], fits: !!heights && fit >= FITS }
}
/** The first `kana` kana of a melody. */
export const beginning = (heights: number[], kana: number): number[] => centred(heights.slice(0, kana * POINTS))

/** The average melody of all recorded words with this accent, for a word of which there is no recording; null when it is too long or too short. */
export const averageMelody = (accent: number, kana: number): number[] | null => MODEL[kana]?.mean[heardFall(accent, kana)] ?? null

/** The fall as it can be heard within `kana` kana: one after the last of them can't. */
export const heardFall = (accent: number, kana: number): number => (accent >= kana ? 0 : accent)

const SIZES = Array.from({ length: 9 }, (_, i) => 2 ** ((i - 4) / 4))
/** Log likelihood of each of `wanted` melodies, at the size that suits it best. */
function compare(heights: number[], wanted: number[][], inverse: number[][], size: number): number[] {
  return wanted.map((w) => Math.max(...SIZES.map((a) => {
    const spread = clamp(a * size, 0.35, 1), off = heights.map((v, i) => v - a * w[i])
    let q = 0
    for (let i = 0; i < off.length; i++) for (let j = 0; j < off.length; j++) q += off[i] * inverse[i][j] * off[j]
    return -q / 4 / spread ** 2 - heights.length * 0.25 * Math.log(spread) - (Math.log(a) / 0.6) ** 2 / 2
  })))
}
function shares(logs: number[]): number[] {
  const top = Math.max(...logs), e = logs.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0)
  return e.map((v) => v / sum)
}
const modelFor = (heights: number[]) => MODEL[heights.length / POINTS] as (typeof MODEL)[string] | undefined
/** How likely each accent is: at 0 that it never falls, at n that it falls after kana n. */
export function likelyFalls(heights: number[], size = 0.8): number[] {
  const m = modelFor(heights)
  return m ? shares(compare(heights, m.mean.map((r) => r.map((v) => v * size)), m.inverse, size)) : []
}

export interface PairAccent { /** the accent it came across as; undefined when it could be either */ heard?: number; /** neither of the two */ other?: boolean }
/** Which word of a pitch pair was said? `falls`: those of both words, as heardFall() gives them. */
export function judgePitchPair(heights: number[], falls: [number, number]): PairAccent {
  const p = likelyFalls(heights)
  const third = p.findIndex((v, i) => v >= 0.9 && !falls.includes(i))
  if (third >= 0) return { heard: third, other: true }
  const [a, b] = falls.map((f) => p[f] ?? 0)
  if (!(a + b > 0) || Math.max(a, b) < 0.8 * (a + b)) return {}
  return { heard: a > b ? falls[0] : falls[1] }
}

export type AccentAnswer = { verdict: 'right' } | { verdict: 'wrong'; heard: number } | { verdict: 'unsure' }
/**
 * Did the learner say a word with its accent? `original`: how the speaker said it, which in the middle of a sentence is
 * often flatter than the word alone. So a take only counts as wrong when it neither has the melody of that accent nor
 * resembles the original.
 */
export function judgeAccent(heights: number[], original: number[], accent: number): AccentAnswer {
  const m = modelFor(heights)
  const own = m?.mean[accent]
  if (!m || !own || original.length !== heights.length) return { verdict: 'unsure' }
  let size = 0.55
  if (accent) {
    const w = own.map((_, i) => own.reduce((s, v, j) => s + v * m.inverse[i][j], 0))
    size = clamp(original.reduce((s, v, i) => s + v * w[i], 0) / own.reduce((s, v, i) => s + v * w[i], 0), 0.25, 1.3)
  }
  const accents = likelyFalls(heights, size)
  const like = shares(compare(heights, m.mean.map((r) => r.map((v, i) => original[i] + size * (v - own[i]))), m.inverse, size))
  const heard = accents.indexOf(Math.max(...accents))
  if (heard !== accent && accents[heard] >= 0.7 && accents[accent] < 0.1 && like[accent] < 0.2) return { verdict: 'wrong', heard }
  return { verdict: accents[accent] >= 0.8 && like[accent] >= 0.3 ? 'right' : 'unsure' }
}

/** Whether the speaker's own accent can be read here. In the middle of a sentence the voice often hardly falls, and then nobody can be judged by it. */
export const showsAccent = (original: number[], accent: number): boolean => judgeAccent(original, original, accent).verdict === 'right'
/** Under this a take doesn't move like the original. */
const ALIKE = 0.3
function likeness(a: number[], b: number[]): number {
  const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0)
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b) || 1)
}
/**
 * The same for a word inside a sentence, where falls are flatter and one is easily missed or imagined. An answer only
 * stands when a plain comparison agrees: "right" for a take that moves like the original, "wrong" for one that moves more
 * like the average word with the other accent. Between native speakers who read the same 96 sentences (FLEURS), it calls
 * 7 in 100 falling words wrong and 1 in 100 flat ones; without the comparison, 20 falling ones.
 * `known`: the accent of the original is certain, because the synthetic voice was told how to say it. It falls late and
 * can seldom be read, but the same readers held against it came out no worse: 3 of 69 falling words wrong, 0 of 130 flat.
 */
export function judgeInSentence(heights: number[], original: number[], accent: number, known = false): AccentAnswer {
  if (original.length !== heights.length || (!known && !showsAccent(original, accent))) return { verdict: 'unsure' }
  const answer = judgeAccent(heights, original, accent)
  const alike = likeness(centred(heights), centred(original))
  const stands = answer.verdict === 'right' ? alike >= ALIKE : answer.verdict === 'wrong' && alike < likeness(centred(heights), modelFor(heights)!.mean[answer.heard])
  return stands ? answer : { verdict: 'unsure' }
}
