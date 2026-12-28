/**
 * Immediate feedback while speaking along: which kana are on the melody, too high or too low.
 * Like the full grade it compares shapes: the height of the learner's voice, and how far they trail the
 * original, are worked out from the line itself and taken out first. The full grade still comes from the recording.
 */
import type { CurvePoint, MoraTiming } from '@shared/types'
import { clamp, lowerBound, median } from './geometry'

export type LiveVerdict = 'on' | 'high' | 'low' | 'missed'
export interface LiveMark {
  verdict: LiveVerdict
  /** yours minus original, semitones */
  delta?: number
  /** false while the kana is still being said */
  final: boolean
  /** performance.now() of the moment it became final */
  at: number
}
export interface LiveTally {
  /** 0..100, average over the kana judged so far */
  score: number
  judged: number
  streak: number
  best: number
  /** while emulating the speaker: semitones above or below the height to aim for */
  height?: number
}
export interface JudgedLine { id: string; points: CurvePoint[]; timings: MoraTiming[] }
export interface LiveVoice {
  /** frames on the media clock, oldest first; hz 0 where no pitch was found, `loud` where there was a sound all the same */
  frames: { t: number; hz: number; loud?: boolean }[]
  /** now, on the same clock */
  now: number
  centreHz: number
  /** the centre comes from earlier speech, not from a guess */
  known: boolean
}
export interface JudgeOptions {
  /** 0..1, from the settings */
  strictness: number
  /** set in song mode: compare actual notes, in any octave, with this as the original's zero */
  songCentreHz?: number
}

/** seconds the learner may be ahead of or behind the original */
const LAGS = Array.from({ length: 15 }, (_, i) => i * 0.05 - 0.3)
/** The live pitch of a moment is only certain a few frames later. */
const SETTLE = 0.06
/** seconds of the line that decide how high the voice is */
const MEMORY = 4
/** The full grade calls a kana high or low from 2.4 times the tolerance, but it also forgives a flatter or sinking voice. */
const ON = 2.4
export const tolerance = (strictness: number) => 1.35 - 0.7 * clamp(strictness, 0, 1)

interface Pair { /** time in the original */ t: number; d: number }
interface State { offset: number; shown: number; lag: number; next: number; heard: boolean; silent: number[]; /** the last kana with a pitch in both voices */ last?: { ref: number; mine: number }; marks: (LiveMark | undefined)[] }

export class LiveJudge {
  readonly tally: LiveTally = { score: 0, judged: 0, streak: 0, best: 0 }
  /** squares of the misses and of the original's own heights, and its clear rises and falls with the part of them that was followed */
  private sum = { miss: 0, own: 0, heard: 0, need: 0, moved: 0 }
  /** Someone who trails the original by a moment does so in every line. */
  private lag = 0.1
  /** the lag has been measured, no longer assumed */
  private fitted = false
  private lines = new Map<string, State>()

  marks(id: string): (LiveMark | undefined)[] | undefined { return this.lines.get(id)?.marks }
  /** How far the voice sits above its usual height in this line, eased so that the drawn curve doesn't jump. */
  offset(id: string): number { return this.lines.get(id)?.shown ?? 0 }
  /** The same line is about to be said again. How far the learner trails stays known. */
  again(id: string) { this.lines.delete(id) }
  done(line: JudgedLine): boolean { return (this.lines.get(line.id)?.next ?? 0) >= line.timings.length }

  /** Looks at the newest sound. True when a kana got its final mark. */
  update(line: JudgedLine, voice: LiveVoice, o: JudgeOptions): boolean {
    const { points, timings } = line
    if (!timings.length || !points.length) return false
    let s = this.lines.get(line.id)
    if (!s) this.lines.set(line.id, (s = { offset: 0, shown: 0, lag: this.lag, next: 0, heard: false, silent: [], marks: new Array(timings.length).fill(undefined) }))
    if (s.next >= timings.length) return false
    const song = o.songCentreHz
    const from = timings[0].start
    const to = timings[timings.length - 1].end
    const frames = voice.frames.slice(lowerBound(voice.frames, Math.max(from + LAGS[0], voice.now - MEMORY)))
      .map((f) => ({ t: f.t, st: f.hz > 0 ? 12 * Math.log2(f.hz / (song ?? voice.centreHz)) : null, loud: f.loud }))
    const pairs = (lag: number): { both: Pair[]; apart: number } => {
      const both: Pair[] = []
      let apart = 0
      for (const f of frames) {
        const t = f.t - lag
        if (t < from || t > to) continue
        const r = refAt(points, t)
        if (f.st !== null && r !== null) both.push({ t, d: song ? fold(f.st - r) : f.st - r })
        else if ((f.st === null) !== (r === null)) apart++
      }
      return { both, apart }
    }

    // How far behind: where the two melodies, and their pauses, fit best. A level line can't tell, so changes need a reason.
    let best = pairs(s.lag)
    if (best.both.length >= 20) {
      const cost = (p: typeof best, lag: number) => {
        if (p.both.length < 12) return Infinity
        const mid = song ? 0 : median(p.both.map((q) => q.d))
        const off = p.both.reduce((a, q) => a + Math.min(6, Math.abs(q.d - mid)), 0)
        return (off + 3 * p.apart) / (p.both.length + p.apart) + 1.2 * Math.abs(lag - s.lag) + 0.5 * Math.abs(lag - 0.1)
      }
      let least = cost(best, s.lag)
      let lag = s.lag
      for (const l of LAGS) {
        const p = pairs(l)
        const c = cost(p, l)
        if (c < least - 0.05) { least = c; lag = l; best = p }
      }
      this.lag = s.lag = lag
      this.fitted = true
    }
    const { both } = best
    // The usual height of the voice counts until this line has said enough about it, unless someone else is speaking now.
    const mid = song || !both.length ? 0 : median(both.map((q) => q.d))
    const prior = voice.known && Math.abs(mid) < 6 ? 30 * Math.max(0, 1 - both.length / 60) : 0
    s.offset = both.length ? (mid * both.length) / (both.length + prior) : 0
    s.shown += (s.offset - s.shown) * 0.2
    if (both.length >= 4) s.heard = true

    const tol = tolerance(o.strictness)
    const verdict = (d: number): LiveVerdict => (Math.abs(d) <= ON * tol ? 'on' : d > 0 ? 'high' : 'low')
    // Without any idea of the voice or of how far it trails, the very first kana wait for a little more of it.
    if ((!this.fitted || (!voice.known && !song)) && both.length < 20 && voice.now < to + s.lag) return false
    let settled = false
    for (let i = s.next; i < timings.length; i++) {
      const m = timings[i]
      if (voice.now < m.start + s.lag) break
      const mine = both.filter((q) => q.t >= m.start && q.t < m.end)
      const final = voice.now >= m.end + s.lag + SETTLE
      const delta = mine.length ? median(mine.map((q) => q.d)) - s.offset : undefined
      if (!final) {
        s.marks[i] = delta !== undefined && mine.length >= 5 ? { verdict: verdict(delta), delta, final, at: 0 } : undefined
        continue
      }
      s.next = i + 1
      s.marks[i] = undefined
      const sung = points.slice(lowerBound(points, m.start), lowerBound(points, m.end)).filter((p) => p.st !== null).length
      if (delta !== undefined && mine.length >= 3) {
        s.silent = []
        s.marks[i] = { verdict: verdict(delta), delta, final, at: performance.now() }
        const ref = median(mine.map((q) => refAt(points, q.t) ?? 0))
        this.follow(s, ref, delta)
        this.count(s.marks[i]!.verdict === 'on', tol)
        settled = true
      } else if (sung >= 3 && s.heard) {
        const lag = s.lag
        const during = frames.filter((f) => f.t - lag >= m.start && f.t - lag < m.end)
        // The live pitch can lose a rough voice for a moment. The recording is judged with more care, so nothing is said here.
        if (during.filter((f) => f.loud).length > during.length * 0.3) { s.silent = []; continue }
        // One kana without a sound is often just a soft one. Two in a row were left out.
        s.silent.push(i)
        if (s.silent.length >= 2) {
          for (const k of s.silent) if (!s.marks[k]) { s.marks[k] = { verdict: 'missed', final, at: performance.now() }; this.count(false, tol) }
          settled = true
        }
      }
    }
    return settled
  }

  /** Off by a semitone and a half hardly matters where the melody is lively, and is everything where the voice should move by two. */
  private follow(s: State, ref: number, delta: number) {
    const { sum } = this
    sum.heard++
    sum.miss += Math.min(9, Math.abs(delta)) ** 2
    sum.own += ref ** 2
    const mine = ref + delta
    if (s.last && Math.abs(ref - s.last.ref) >= 1.2) {
      const step = ref - s.last.ref
      sum.need += Math.abs(step)
      sum.moved += Math.abs(step) * clamp(((mine - s.last.mine) / step + 0.1) / 0.7, 0, 1)
    }
    s.last = { ref, mine }
  }
  /** Close to what the full grade will say about the melody, so that the two don't contradict each other. */
  private count(on: boolean, tol: number) {
    const t = this.tally
    const { miss, own, heard, need, moved } = this.sum
    t.judged++
    const off = heard ? Math.sqrt(miss / heard) / Math.max(1.8, Math.sqrt(own / heard)) : 0
    const shape = 100 / (1 + (off / (0.63 * tol)) ** 1.6)
    t.score = (0.75 * shape + 25 * (need ? moved / need : 1)) * (heard / t.judged)
    t.streak = on ? t.streak + 1 : 0
    t.best = Math.max(t.best, t.streak)
  }
}

const fold = (d: number) => d - 12 * Math.round(d / 12)
/** The original's pitch at a moment, null where it has none. */
function refAt(points: CurvePoint[], t: number): number | null {
  const i = lowerBound(points, t)
  const a = points[i - 1]
  const b = points[i]
  const p = !a ? b : !b ? a : t - a.t < b.t - t ? a : b
  return p && Math.abs(p.t - t) < 0.02 ? p.st : null
}
