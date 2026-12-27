/**
 * Causal pitch tracker for drawing while the learner speaks. SwiftF0 needs 160 ms of future
 * audio, too late for a live line, so this uses McLeod's normalised square difference on
 * 40 ms windows at 16 kHz. Graded results always come from SwiftF0.
 */
import { SR } from './dsp'

export const LIVE_WINDOW = 640
export const LIVE_HOP = 160
/** semitones; larger steps between neighbouring frames are slips, not speech */
const JUMP = 6

/** `before`: pitches of the frames just before this one, oldest first, that were held back until it was clear they are a voice */
export interface LiveFrame { hz: number; confidence: number; rmsDb: number; before?: number[] }

export class LiveTracker {
  /** last pitch that was drawn; 0 after a real gap */
  private last = 0
  private quiet = 0
  /** pitches of the current unbroken line, newest last */
  private line: number[] = []
  /** consecutive frames that disagree with the line, or that wait to start a new one */
  private waiting: number[] = []
  constructor(private readonly fmin = 65, private readonly fmax = 600) {}
  /** `x` is the newest LIVE_WINDOW samples at 16 kHz */
  frame(x: Float32Array): LiveFrame {
    let e = 0, dc = 0
    for (let i = 0; i < x.length; i++) dc += x[i]
    dc /= x.length
    for (let i = 0; i < x.length; i++) e += (x[i] - dc) ** 2
    const rmsDb = Math.max(-90, 10 * Math.log10(e / x.length + 1e-12))
    if (rmsDb < -58) return this.none(rmsDb, 0)
    const maxLag = Math.min(Math.ceil(SR / this.fmin), x.length - 160), minLag = Math.floor(SR / this.fmax)
    const n = new Float64Array(maxLag + 2)
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let ac = 0, m = 0
      for (let i = 0, N = x.length - lag; i < N; i++) { const a = x[i] - dc, b = x[i + lag] - dc; ac += a * b; m += a * a + b * b }
      n[lag] = m > 0 ? (2 * ac) / m : 0
    }
    // Highest peak, then the shortest lag whose peak is nearly as high
    const peaks: { lag: number; v: number }[] = []
    for (let l = minLag; l <= maxLag; l++) if (n[l] > 0.3 && n[l] >= n[l - 1] && n[l] > n[l + 1]) {
      const d = n[l - 1] - 2 * n[l] + n[l + 1], o = d ? (0.5 * (n[l - 1] - n[l + 1])) / d : 0
      peaks.push({ lag: l + o, v: n[l] - 0.25 * (n[l - 1] - n[l + 1]) * o })
    }
    if (!peaks.length) return this.none(rmsDb, 0)
    const top = Math.max(...peaks.map((p) => p.v))
    let best = peaks.find((p) => p.v >= top * 0.87)!
    // Stay in the octave we were in, but never let one early slip downwards pin the line there
    if (this.last) {
      const near = peaks.filter((p) => p.v >= top * 0.75 && Math.abs(12 * Math.log2(SR / p.lag / this.last)) < 5).sort((a, b) => b.v - a.v)[0]
      if (near && (near.lag < best.lag || near.v > best.v + 0.08)) best = near
    }
    let confidence = Math.max(0, Math.min(1, best.v))
    if (confidence < 0.65) {
      // A line that is already there may pass through a less clear moment, as between two kana, when the pitch runs on.
      const from = this.line.length && !this.quiet ? this.line[this.line.length - 1] : 0
      const on = from ? peaks.filter((p) => p.v > 0.45 && Math.abs(12 * Math.log2(SR / p.lag / from)) < 1.5).sort((a, b) => b.v - a.v)[0] : undefined
      if (!on) return this.none(rmsDb, confidence)
      best = on; confidence = Math.max(0.41, Math.min(1, on.v))
    }
    const hz = SR / best.lag, gap = (p: number, q: number) => Math.abs(12 * Math.log2(p / q))
    this.quiet = 0
    const silent = { hz: 0, confidence, rmsDb }
    if (this.line.length) {
      const mid = [...this.line].sort((p, q) => p - q)[this.line.length >> 1]
      if (gap(hz, mid) <= JUMP && gap(hz, this.line[this.line.length - 1]) <= JUMP) {
        this.waiting.length = 0
        this.line.push(hz)
        if (this.line.length > 7) this.line.shift()
        this.last = hz
        return { hz, confidence, rmsDb }
      }
    }
    // A new line, or a leap: draw nothing until a few frames in a row agree. A leap of about an octave
    // away from what was just sung is nearly always a consonant, so it has to hold out longer.
    if (this.waiting.length && gap(hz, this.waiting[this.waiting.length - 1]) > 1.5) this.waiting.length = 0
    this.waiting.push(hz)
    const need = this.last && gap(hz, this.last) > JUMP ? 5 : 3
    if (this.waiting.length < need) return silent
    const before = this.waiting.slice(0, -1)
    this.line = this.waiting; this.waiting = []; this.last = hz
    return { hz, confidence, rmsDb, before }
  }
  private none(rmsDb: number, confidence: number) {
    this.waiting.length = 0
    if (++this.quiet > 1) this.line.length = 0
    if (this.quiet > 25) this.last = 0
    return { hz: 0, confidence, rmsDb }
  }
}
