/**
 * The learner's own recording with another melody: same voice, same words, same timing, new pitch.
 *
 * Pitch-synchronous overlap-add: the voiced parts are cut into pieces of two pitch periods, one
 * around each beat of the vocal folds, and the pieces are laid down again at the spacing of the
 * wanted pitch. The shape of each piece, and with it the voice and the vowel, stays as it was.
 */
import type { CurvePoint, PitchTrack } from '@shared/types'
import { clamp, hzToSt, median, stToHz } from './dsp'

/** A voice moved further than this stops sounding like itself. */
const LIMIT = 12

export interface Melody {
  /** the original's curve: t in seconds from the start of the line, semitones around its own middle */
  original: CurvePoint[]
  /** moments of the recording and the moments of the line that belong to them, both rising */
  places: [take: number, line: number][]
  /** where the middle of the voice should be; the learner's own height when absent */
  middleHz?: number
}

/** Value at x of a line through points that are sorted by their first number; level beyond both ends unless `slope` is given. */
function through(points: [number, number][], x: number, slope?: number): number {
  const n = points.length
  if (x <= points[0][0]) return points[0][1] + (slope ? (x - points[0][0]) * slope : 0)
  if (x >= points[n - 1][0]) return points[n - 1][1] + (slope ? (x - points[n - 1][0]) * slope : 0)
  let lo = 0, hi = n - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m][0] <= x) lo = m; else hi = m }
  const [x0, y0] = points[lo], [x1, y1] = points[hi]
  return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1
}

/** The pitch each frame should have, in Hz: the original's melody around the learner's own middle, or around `middleHz`. 0 where there is no voice. */
export function wantedPitch(track: PitchTrack, { original, places, middleHz }: Melody, rate = 1): Float32Array | null {
  const ref = original.flatMap((p): [number, number][] => (p.st === null ? [] : [[p.t, p.st]]))
  if (ref.length < 3 || places.length < 2) return null
  const from = places[0][0] - 0.15, to = places[places.length - 1][0] + 0.15
  const want = new Float64Array(track.hz.length).fill(NaN), gap: number[] = []
  for (let i = 0; i < track.hz.length; i++) {
    const t = track.startSec + i * track.hopSec
    if (!(track.hz[i] > 0) || t < from || t > to) continue
    want[i] = through(ref, through(places, t, rate))
    gap.push(hzToSt(track.hz[i]) - want[i])
  }
  if (gap.length < 3) return null
  const middle = middleHz ? hzToSt(middleHz) : median(gap)
  return Float32Array.from(want, (w, i) => {
    if (Number.isNaN(w)) return track.hz[i]
    // The original moves on while a consonant is still being said, so a jump between two frames is spread a little.
    const near = [want[i - 1], w, want[i + 1]].filter((v) => v !== undefined && !Number.isNaN(v))
    const st = near.reduce((a, b) => a + b, 0) / near.length + middle, own = hzToSt(track.hz[i])
    return stToHz(own + clamp(st - own, -LIMIT, LIMIT))
  })
}

/** Beats of the voice in [a, b): each one is where the wave looks most like it did around the beat before. */
function beats(x: Float32Array, a: number, b: number, period: (at: number) => number): number[] {
  const mid = (a + b) >> 1, first = Math.round(period(mid))
  let top = mid, sign = 1, best = 0
  for (let i = Math.max(a, mid - first); i < Math.min(b, mid + first); i++) if (Math.abs(x[i]) > best) { best = Math.abs(x[i]); top = i; sign = Math.sign(x[i]) }
  const step = (at: number, dir: 1 | -1): number => {
    const p = period(at), half = Math.round(p * 0.5), reach = Math.round(p * 0.2), aim = Math.round(at + dir * p)
    let found = aim, high = -Infinity
    for (let k = aim - reach; k <= aim + reach; k++) {
      let s = 0, e = 1e-9
      for (let j = -half; j <= half; j += 2) { const u = x[at + j] ?? 0, v = x[k + j] ?? 0; s += u * v; e += v * v }
      const like = s / Math.sqrt(e) + 0.02 * sign * (x[k] ?? 0) - Math.abs(k - aim) * 1e-6
      if (like > high) { high = like; found = k }
    }
    return found
  }
  const out = [top]
  for (let at = step(top, -1), last = top; at > a && at < last; last = at, at = step(at, -1)) out.unshift(at)
  for (let at = step(top, 1), last = top; at < b && at > last; last = at, at = step(at, 1)) out.push(at)
  return out
}

/** `wanted`: Hz for every frame of the track. Everything without a voice stays exactly as it was. */
export function shiftPitch(x: Float32Array, sampleRate: number, track: PitchTrack, wanted: Float32Array): Float32Array {
  const out = x.slice(), hop = track.hopSec * sampleRate, zero = track.startSec * sampleRate
  const value = (v: Float32Array, i0: number, i1: number, at: number) => {
    const p = clamp((at - zero) / hop, i0, i1 - 1), i = Math.min(i1 - 1, Math.floor(p)), k = Math.min(i1 - 1, i + 1)
    return v[i] + (v[k] - v[i]) * (p - i)
  }
  for (let i0 = 0; i0 < track.hz.length;) {
    if (!(track.hz[i0] > 0)) { i0++; continue }
    let i1 = i0 + 1
    while (i1 < track.hz.length && track.hz[i1] > 0 && Math.abs(hzToSt(track.hz[i1]) - hzToSt(track.hz[i1 - 1])) < 7) i1++
    const a = Math.max(0, Math.round(zero + (i0 - 0.5) * hop)), b = Math.min(x.length, Math.round(zero + (i1 - 0.5) * hop))
    const from = i0
    i0 = i1
    if (i1 - from < 2 || b - a < sampleRate * 0.02) continue
    const marks = beats(x, a, b, (at) => sampleRate / value(track.hz, from, i1, at))
    if (marks.length < 3) continue
    const left = (k: number) => (k ? marks[k] - marks[k - 1] : marks[1] - marks[0]), right = (k: number) => (k < marks.length - 1 ? marks[k + 1] - marks[k] : left(k))
    const lay = (k: number, at: number, gain: number) => {
      const l = left(k), r = right(k), c = marks[k]
      for (let j = -l + 1; j < r; j++) { const to = at + j; if (to >= 0 && to < out.length) out[to] += gain * (x[c + j] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * j) / (j < 0 ? l : r))) }
    }
    // Taking the pieces out leaves what has no pitch; the windows of neighbours add up to one.
    for (let k = 0; k < marks.length; k++) lay(k, marks[k], -1)
    let k = 0
    for (let at = marks[0]; at <= marks[marks.length - 1] + 1;) {
      while (k < marks.length - 1 && Math.abs(marks[k + 1] - at) <= Math.abs(marks[k] - at)) k++
      const period = sampleRate / value(wanted, from, i1, at)
      lay(k, Math.round(at), Math.sqrt(period / ((left(k) + right(k)) / 2)))
      at += period
    }
  }
  return out
}
