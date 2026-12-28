import type { CurvePoint, PitchTrack } from '@shared/types'
import { hzToSt, median, quantile, stToHz } from './dsp'
import { HOP_SEC, type RawPitch } from './swiftf0'

export const TRACK_VERSION = 3
export const VOICED = 0.5
/** Below VOICED a frame still counts when it carries on from a clear one next to it. */
const FAINT = 0.2
/** The noise of し or さ can pass for a pitch for a moment, but only a voice makes the model this sure. */
const SOLID = 0.7
/** Longest faint edge, frames */
const EDGE = 5
/** Media is analysed over the whole range so that songMode can be switched later without a new pass. */
export const FMIN = 60
export const FMAX_SONG = 1100
export const FMAX_SPEECH = 600
/** Frames of context `cleanPitch` needs on each side to give the same answer on a slice as on the whole. */
export const CLEAN_MARGIN = 80

/**
 * A voice swings in and out over a few frames in which the model is not sure yet. Where the pitch
 * runs on smoothly from a clear frame, those belong to the voice; on a short kana they can be half of it.
 */
function followEdges(raw: RawPitch, st: Float64Array, fmax: number) {
  const n = st.length, clear = Array.from(st, (v) => !Number.isNaN(v))
  // Only a stretch with a solid frame in it has edges worth following
  for (let i = 0; i < n;) {
    if (!clear[i]) { i++; continue }
    let j = i, best = 0
    while (j < n && clear[j]) best = Math.max(best, raw.confidence[j++])
    if (best < SOLID) clear.fill(false, i, j)
    i = j
  }
  for (const dir of [1, -1]) for (let i = 0; i < n; i++) {
    if (!clear[i] || clear[i + dir]) continue
    for (let k = i + dir, steps = 0; k >= 0 && k < n && Number.isNaN(st[k]) && steps < EDGE; k += dir, steps++) {
      if (raw.confidence[k] < FAINT || raw.hz[k] < FMIN || raw.hz[k] > fmax || raw.energyDb[k] < raw.energyDb[i] - 18) break
      const v = hzToSt(raw.hz[k])
      if (Math.abs(v - st[k - dir]) > 2.5) break
      st[k] = v
    }
  }
}
/** Two frames are enough when both are certain and not much quieter than the loudest speech within half a second. */
function sure(raw: RawPitch, a: number, b: number): boolean {
  let top = -Infinity
  for (let k = Math.max(0, a - 32); k < Math.min(raw.energyDb.length, b + 32); k++) top = Math.max(top, raw.energyDb[k])
  for (let k = a; k < b; k++) if (raw.confidence[k] < 0.7 || raw.energyDb[k] < top - 14) return false
  return true
}

/**
 * Turns raw model output into a drawable contour: gates on confidence, undoes short octave jumps,
 * drops blips and smooths lightly. hz becomes 0 where unvoiced.
 */
export function cleanPitch(raw: RawPitch, fmax = FMAX_SONG): Float32Array {
  const n = raw.hz.length
  const st = new Float64Array(n).fill(NaN)
  for (let i = 0; i < n; i++) if (raw.confidence[i] >= VOICED && raw.hz[i] >= FMIN && raw.hz[i] <= fmax && raw.energyDb[i] > -70) st[i] = hzToSt(raw.hz[i])
  followEdges(raw, st, fmax)
  // One-frame dropouts inside a voiced run
  for (let i = 1; i < n - 1; i++) if (Number.isNaN(st[i]) && raw.confidence[i] > 0.3 && Math.abs(st[i - 1] - st[i + 1]) < 2) st[i] = (st[i - 1] + st[i + 1]) / 2
  // Pieces without a jump inside; a short piece an octave away from its surroundings is moved back
  const pieces: [number, number][] = []
  for (let i = 0; i < n;) {
    if (Number.isNaN(st[i])) { i++; continue }
    let j = i + 1
    while (j < n && !Number.isNaN(st[j]) && Math.abs(st[j] - st[j - 1]) < 7) j++
    pieces.push([i, j]); i = j
  }
  const fixed = st.slice()
  for (const [a, b] of pieces) {
    if (b - a > 16) continue
    const around: number[] = []
    for (let k = Math.max(0, a - 32); k < Math.min(n, b + 32); k++) if ((k < a || k >= b) && !Number.isNaN(st[k])) around.push(st[k])
    if (around.length < Math.max(8, (b - a) * 1.5)) continue
    const centre = median(around), own = median(st.subarray(a, b))
    // A real voice rarely moves this far this briefly; only exact-looking octaves are touched.
    const oct = Math.round((own - centre) / 12), near = (jump: number) => Math.abs(Math.abs(jump) - 12) < 2.5
    const touching = (a > 0 && near(st[a] - st[a - 1])) || (b < n && near(st[b] - st[b - 1]))
    if (oct && touching && Math.abs(own - centre - 12 * oct) < 3.5) for (let k = a; k < b; k++) fixed[k] -= 12 * oct
  }
  // Voiced islands shorter than ~50 ms are noise, not speech
  for (let i = 0; i < n;) {
    if (Number.isNaN(fixed[i])) { i++; continue }
    let j = i
    while (j < n && !Number.isNaN(fixed[j])) j++
    // ...unless the model is sure of them and they are as loud as the speech around: a quick う between two consonants
    if (j - i < 2 || (j - i < 3 && !sure(raw, i, j))) fixed.fill(NaN, i, j)
    i = j
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(fixed[i])) continue
    const a = i > 0 ? fixed[i - 1] : NaN, b = i < n - 1 ? fixed[i + 1] : NaN
    let v = fixed[i]
    if (!Number.isNaN(a) && !Number.isNaN(b)) v = Math.max(Math.min(a, b), Math.min(Math.max(a, b), v))
    out[i] = stToHz(v)
  }
  return out
}

export const makeTrack = (raw: RawPitch, startSec = 0, fmax = FMAX_SONG): PitchTrack =>
  ({ version: TRACK_VERSION, hopSec: HOP_SEC, startSec, hz: cleanPitch(raw, fmax), confidence: raw.confidence, energyDb: raw.energyDb })

/** Copy of the frames covering [start, end]. */
export function sliceTrack(t: PitchTrack, start: number, end: number): PitchTrack {
  const a = Math.max(0, Math.min(t.hz.length, Math.floor((start - t.startSec) / t.hopSec)))
  const b = Math.max(a, Math.min(t.hz.length, Math.ceil((end - t.startSec) / t.hopSec) + 1))
  return { version: t.version, hopSec: t.hopSec, startSec: t.startSec + a * t.hopSec, hz: t.hz.slice(a, b), confidence: t.confidence.slice(a, b), energyDb: t.energyDb.slice(a, b) }
}

// ───────────── Storage ─────────────
const toB64 = (a: Uint8Array) => {
  let s = ''
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (s: string) => {
  const b = atob(s), out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}
/** 4 bytes per frame: pitch as uint16 (1/10 cent steps would be wasteful; 1 cent), confidence and level as uint8. */
export function serializeTrack(t: PitchTrack): unknown {
  const n = t.hz.length, p = new Uint8Array(n * 2), c = new Uint8Array(n), e = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const v = t.hz[i] > 0 ? Math.max(1, Math.min(65535, Math.round(1200 * Math.log2(t.hz[i] / 20)))) : 0
    p[i * 2] = v & 255; p[i * 2 + 1] = v >> 8
    c[i] = Math.round(Math.max(0, Math.min(1, t.confidence[i])) * 255)
    e[i] = Math.round(Math.max(0, Math.min(255, (t.energyDb[i] + 100) * 2.5)))
  }
  return { format: 'yokuyo-pitch', version: TRACK_VERSION, hopSec: t.hopSec, startSec: t.startSec, frames: n, pitch: toB64(p), confidence: toB64(c), energy: toB64(e) }
}
export function deserializeTrack(data: unknown): PitchTrack | null {
  try {
    const d = data as Record<string, unknown>
    if (!d || d.format !== 'yokuyo-pitch' || d.version !== TRACK_VERSION) return null
    const n = d.frames as number, hopSec = d.hopSec as number, startSec = d.startSec as number
    if (!Number.isInteger(n) || n < 0 || !(hopSec > 0) || !Number.isFinite(startSec)) return null
    const p = fromB64(d.pitch as string), c = fromB64(d.confidence as string), e = fromB64(d.energy as string)
    if (p.length !== n * 2 || c.length !== n || e.length !== n) return null
    const hz = new Float32Array(n), confidence = new Float32Array(n), energyDb = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const v = p[i * 2] | (p[i * 2 + 1] << 8)
      hz[i] = v ? 20 * 2 ** (v / 1200) : 0
      confidence[i] = c[i] / 255; energyDb[i] = e[i] / 2.5 - 100
    }
    return { version: TRACK_VERSION, hopSec, startSec, hz, confidence, energyDb }
  } catch { return null }
}

// ───────────── Curves ─────────────
/** Pitch in semitones re A4 for frames [0, n), NaN where unvoiced or out of the speech range. */
export function semitoneFrames(t: PitchTrack, song = false): Float64Array {
  const st = Float64Array.from(t.hz, (h) => (h > 0 ? hzToSt(h) : NaN))
  if (song) return st
  const v = st.filter((x) => !Number.isNaN(x))
  if (v.length < 4) return st
  // Frames far outside the speaker's own range are music, noise or a missed octave.
  const mid = median(v), spread = Math.max(12, 2.2 * (quantile(v, 0.85) - quantile(v, 0.15)))
  const top = mid > hzToSt(480) ? Infinity : hzToSt(FMAX_SPEECH)
  for (let i = 0; i < st.length; i++) if (Math.abs(st[i] - mid) > spread + 3 || st[i] > top) st[i] = NaN
  return st
}
/** Middle of a speaker's range: halfway between the median and the 15–85 % midpoint, which resists long flat tails. */
export function robustCentre(st: ArrayLike<number>): number {
  const v: number[] = []
  for (let i = 0; i < st.length; i++) if (!Number.isNaN(st[i])) v.push(st[i])
  return v.length ? median(v) * 0.5 + (quantile(v, 0.15) + quantile(v, 0.85)) * 0.25 : NaN
}
export function toSemitones(track: PitchTrack, start: number, end: number): { points: CurvePoint[]; centreHz: number } {
  const s = sliceTrack(track, start, end), st = semitoneFrames(s), centre = robustCentre(st)
  const points: CurvePoint[] = []
  for (let i = 0; i < st.length; i++) points.push({ t: s.startSec + i * s.hopSec, st: Number.isNaN(st[i]) ? null : st[i] - centre })
  return { points, centreHz: Number.isNaN(centre) ? 0 : stToHz(centre) }
}
