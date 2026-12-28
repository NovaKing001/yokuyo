/**
 * Where a vowel sits in the mouth, from the first two resonances of the voice (formants).
 * F1 rises as the mouth opens, F2 as the tongue moves forward and the lips spread. Both also depend on the size
 * of the speaker, which one factor takes out (see `voiceSize`).
 */
import { Resampler, SR } from './dsp'

const WINDOW = 0.03
/** Highest frequency looked at. How many resonances lie below it depends on the size of the head, so several are tried. */
const CEILINGS = [4400, 4800, 5200, 5700, 6200]
const ORDER = 10

/** Linear prediction (autocorrelation method): 1, a1, a2 ... */
function lpc(x: Float64Array, order: number): Float64Array | null {
  const r = new Float64Array(order + 1)
  for (let k = 0; k <= order; k++) for (let i = k; i < x.length; i++) r[k] += x[i] * x[i - k]
  if (r[0] < 1e-9) return null
  r[0] *= 1 + 1e-6
  const a = new Float64Array(order + 1), t = new Float64Array(order + 1)
  a[0] = 1
  let e = r[0]
  for (let i = 1; i <= order; i++) {
    let s = r[i]
    for (let j = 1; j < i; j++) s += a[j] * r[i - j]
    const k = -s / e
    t.set(a)
    for (let j = 1; j < i; j++) a[j] = t[j] + k * t[i - j]
    a[i] = k
    e *= 1 - k * k
    if (e <= 0) return null
  }
  return a
}
/** All roots of a polynomial with leading 1 (Durand-Kerner). */
function roots(a: Float64Array): [number, number][] {
  const n = a.length - 1, re = new Float64Array(n), im = new Float64Array(n)
  for (let i = 0; i < n; i++) { const w = (2 * Math.PI * i) / n + 0.4; re[i] = 0.9 * Math.cos(w); im[i] = 0.9 * Math.sin(w) }
  for (let pass = 0; pass < 60; pass++) {
    let moved = 0
    for (let i = 0; i < n; i++) {
      let pr = 1, pi = 0
      for (let k = 1; k <= n; k++) { const v = pr * re[i] - pi * im[i] + a[k]; pi = pr * im[i] + pi * re[i]; pr = v }
      let qr = 1, qi = 0
      for (let j = 0; j < n; j++) if (j !== i) { const dr = re[i] - re[j], di = im[i] - im[j], v = qr * dr - qi * di; qi = qr * di + qi * dr; qr = v }
      const q = qr * qr + qi * qi || 1e-30, dr = (pr * qr + pi * qi) / q, di = (pi * qr - pr * qi) / q
      re[i] -= dr; im[i] -= di; moved = Math.max(moved, Math.abs(dr) + Math.abs(di))
    }
    if (moved < 1e-7) break
  }
  return Array.from(re, (v, i) => [v, im[i]] as [number, number])
}
export interface Resonance { hz: number; width: number }
/** Resonances of one moment, lowest first. `x` is sampled at `rate`, twice the highest frequency looked at. */
export function resonances(x: Float32Array, rate: number): Resonance[] {
  const n = x.length, w = new Float64Array(n)
  for (let i = 0; i < n; i++) w[i] = (x[i] - 0.94 * (i ? x[i - 1] : x[0])) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)))
  const a = lpc(w, ORDER)
  if (!a) return []
  return roots(a).filter(([, i]) => i > 1e-6).map(([r, i]) => ({ hz: (Math.atan2(i, r) * rate) / (2 * Math.PI), width: (-Math.log(Math.hypot(r, i)) * rate) / Math.PI }))
    .filter((f) => f.hz > 150 && f.hz < rate / 2 - 100).sort((p, q) => p.hz - q.hz)
}

/** Below this, the sound of the room and the microphone says more than the mouth does. */
const BASS = 250
/**
 * Takes the bass out (second order Butterworth high-pass). Close or bass-heavy microphones lift the lowest part of the
 * voice so much that it pulls F1 down, and え then reads as い and お as う. Voices recorded evenly measure the same with it.
 */
function withoutBass(x: Float32Array): Float32Array {
  const w = (2 * Math.PI * BASS) / SR, c = Math.cos(w), al = Math.sin(w) * Math.SQRT1_2, n = 1 + al
  const b = (1 + c) / 2 / n, a1 = (-2 * c) / n, a2 = (1 - al) / n, y = new Float32Array(x.length)
  // Starts as if the first value had always been there, so that the cut itself makes no click.
  let x1 = x[0] ?? 0, x2 = x1, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) { const v = b * (x[i] - 2 * x1 + x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v }
  return y
}

export interface Formants { f1: number; f2: number; /** how much the two moved about in this stretch, in log units: small = a steady, clear vowel */ spread: number }
const mid = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN }
/** F1 and F2 of one moment among its resonances. */
function firstTwo(r: Resonance[]): [number, number] | null {
  const sharp = r.filter((f) => f.width < 500), a = sharp.find((f) => f.hz > 200 && f.hz < 1150)
  const b = a && sharp.find((f) => f.hz > a.hz + 150 && f.hz < 3300)
  // An open mouth can't have a very high second resonance: then one in between was missed.
  return a && b && b.hz < 3300 - 1.5 * (a.hz - 300) ? [a.hz, b.hz] : null
}
/**
 * Formants of a stretch of a vowel, given 16 kHz samples. The ceiling whose formants keep still the best wins:
 * a wrong one makes them jump between neighbours.
 */
export function formantsOf(sound: Float32Array, step = 0.01): Formants | null {
  const x = withoutBass(sound)
  let best: Formants | null = null, bestCost = Infinity
  for (const top of CEILINGS) {
    const rate = top * 2, y = new Resampler(SR, rate).push(x, true), w = Math.round(WINDOW * rate), f: [number, number][] = []
    let tried = 0
    for (let o = 0; o + w <= y.length; o += Math.round(step * rate)) { tried++; const p = firstTwo(resonances(y.subarray(o, o + w), rate)); if (p) f.push([Math.log(p[0]), Math.log(p[1])]) }
    if (f.length < Math.max(1, tried * 0.6)) continue
    const m = [mid(f.map((p) => p[0])), mid(f.map((p) => p[1]))]
    const spread = mid(f.map((p) => Math.abs(p[0] - m[0]) + Math.abs(p[1] - m[1]))), cost = spread + 0.25 * (1 - f.length / tried)
    if (cost < bestCost) { bestCost = cost; best = { f1: Math.exp(m[0]), f2: Math.exp(m[1]), spread } }
  }
  return best
}

export type VowelId = 'a' | 'i' | 'u' | 'e' | 'o'
export const VOWEL_IDS: VowelId[] = ['a', 'i', 'u', 'e', 'o']
/** Where a vowel lies on the chart once the size of the speaker is taken out: natural logs of F1 and F2. */
export type Spot = [f1: number, f2: number]
interface Zone { mid: Spot; /** covariance: f1 f1, f1 f2, f2 f2 */ cov: [number, number, number] }
/**
 * Fitted on the steady vowels of about 1,800 recordings of native speakers, men and women (Common Voice, CC0;
 * FLEURS and Kanji alive, CC BY 4.0). Such a vowel is accepted as itself in about 3 of 4 cases in running speech and
 * 9 of 10 in single words, and another one in its place in about 1 of 20 or fewer. Not measured on learners.
 */
export const ZONES: Record<VowelId, Zone> = {
  a: { mid: [6.609, 7.289], cov: [0.0196, 0.0027, 0.019] },
  i: { mid: [5.798, 7.823], cov: [0.0354, 0, 0.0078] },
  // Widened towards the back: said on its own, or after a sound the tongue tip has no part in, う lies further back.
  u: { mid: [5.88, 7.31], cov: [0.0145, 0.006, 0.021] },
  e: { mid: [6.203, 7.677], cov: [0.0297, 0.0008, 0.0101] },
  o: { mid: [6.199, 6.9], cov: [0.0343, 0.0114, 0.0244] },
}
/**
 * Resonances of a small speaker lie higher. The height of the voice says enough about that: with it alone, vowels
 * were told apart as well as after measuring all five vowels of the speaker first.
 */
export const voiceSize = (voiceHz: number): number => -1.083 + 0.2165 * Math.log(Math.min(320, Math.max(75, voiceHz)))
export const spotOf = (f: Pick<Formants, 'f1' | 'f2'>, voiceHz: number): Spot => { const s = voiceSize(voiceHz); return [Math.log(f.f1) - s, Math.log(f.f2) - s] }

/** How far a spot is from the middle of a vowel, counted in its usual spread, squared. */
export function distance(p: Spot, v: VowelId): number {
  const { mid: m, cov: [a, b, c] } = ZONES[v], x = p[0] - m[0], y = p[1] - m[1]
  return (c * x * x - 2 * b * x * y + a * y * y) / (a * c - b * b)
}
/** What to change: the mouth is too open or too shut, the tongue too far forward or back (or the lips too round). */
export type Fault = 'open' | 'shut' | 'front' | 'back'
export interface VowelVerdict { fits: boolean; /** the vowel it is nearest to */ nearest: VowelId; faults: Fault[] }
export function judgeVowel(p: Spot, want: VowelId): VowelVerdict {
  const weight = VOWEL_IDS.map((v) => { const [a, b, c] = ZONES[v].cov; return Math.exp(-distance(p, v) / 2) / Math.sqrt(a * c - b * b) })
  const sum = weight.reduce((x, y) => x + y, 1e-30), at = VOWEL_IDS.indexOf(want)
  const fits = distance(p, want) < 6 && weight[at] / sum > 0.4
  const nearest = VOWEL_IDS.reduce((x, y) => (distance(p, y) < distance(p, x) ? y : x))
  const { mid, cov } = ZONES[want], x = (p[0] - mid[0]) / Math.sqrt(cov[0]), y = (p[1] - mid[1]) / Math.sqrt(cov[2])
  const faults: [Fault, number][] = [[x > 0 ? 'open' : 'shut', Math.abs(x)], [y > 0 ? 'front' : 'back', Math.abs(y)]]
  const big = faults.filter((f) => f[1] > 1).sort((q, r) => r[1] - q[1])
  return { fits, nearest, faults: fits ? [] : (big.length ? big : [faults[x * x > y * y ? 0 : 1]]).map((f) => f[0]) }
}
/** One moment of a voice on the chart, from about 40 ms or more of 16 kHz sound. */
export function liveSpot(x: Float32Array, voiceHz: number): Spot | null {
  const f = voiceHz > 0 ? formantsOf(x) : null
  return f && f.spread < 0.2 ? spotOf(f, voiceHz) : null
}
