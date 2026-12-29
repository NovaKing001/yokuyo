import type { CueWord, LineText, MoraTiming, PitchTrack } from '@shared/types'
import { quantile } from './dsp'
import { cls, durationOf, LOG_PRIOR, moraPhones, NCLASS, phoneMap, STEP, type PhoneMap } from './phones'
import { sliceTrack } from './track'

interface State { cls: number; alt: number; mora: number; onset: boolean; pause: boolean; mu: number; sd: number; max: number; startAt?: number }
const EMIT = 0.32
const SIL = cls('sil'), DV = cls('dv')

/** Is a pause possible after mora i? 2 = written pause, 1 = between words, 0 = no. */
export function breaks(line: LineText): number[] {
  const out = new Array<number>(line.morae.length).fill(0)
  line.tokens.forEach((t, i) => {
    const end = t.moraStart + t.moraCount - 1
    if (!t.moraCount) { if (t.moraStart > 0) out[t.moraStart - 1] = 2; return }
    const next = line.tokens[i + 1]
    if (next?.moraCount && !/^(助詞|助動詞)$/.test(next.pos)) out[end] = Math.max(out[end], 1)
  })
  return out
}

/** Finds the character offset of each caption word in the line and returns the mora that starts there. */
function wordAnchors(line: LineText, words: CueWord[]): Map<number, number> {
  const anchors = new Map<number, number>()
  const tokenAt: number[] = []
  let flat = ''
  line.tokens.forEach((t, i) => { for (const c of t.surface) if (/\S/.test(c)) { flat += c; tokenAt.push(tokenAt.length && tokenAt[tokenAt.length - 1] === i ? i : -i - 1) } })
  let at = 0
  for (const w of words) {
    const s = w.text.replace(/\s+/g, '')
    if (!s) continue
    const p = flat.indexOf(s, at)
    if (p < 0 || p - at > 12) continue
    at = p + s.length
    // only words that begin where a token begins tell us about a mora
    const k = tokenAt[p]
    if (k < 0 || (k === 0 && p === 0)) { const t = line.tokens[k < 0 ? -k - 1 : 0]; if (t.moraCount) anchors.set(t.moraStart, w.start) }
  }
  return anchors
}

export interface Segment { cls: number; mora: number; onset: boolean; mayDevoice: boolean; /** frames of the phone map */ from: number; to: number }
export interface Alignment { timings: MoraTiming[]; segments: Segment[]; /** mean log-likelihood ratio per frame, higher = the text fits the audio */ fit: number; /** log-likelihood of the whole stretch, to compare two readings of the same line */ total: number }

/**
 * Fits the sounds of the line to the audio: a segmental Viterbi search where each sound has a
 * class likelihood per 8 ms frame and an expected length, with optional pauses between words.
 */
export function alignLine(line: LineText, map: PhoneMap, words?: CueWord[]): Alignment {
  const M = line.morae.length, T = map.frames
  if (!M) return { timings: [], segments: [], fit: 0, total: 0 }
  const br = breaks(line), phones = moraPhones(line.morae.map((m) => m.kana), br.map((b) => b > 0))
  const anchors = words?.length ? wordAnchors(line, words) : new Map<number, number>()
  // Speaking rate: voiced or loud time shared between the morae, corrected below by a second pass
  const top = quantile(map.db, 0.95), floor = quantile(map.db, 0.05)
  let speech = 0
  for (let t = 0; t < T; t++) if (map.db[t] > Math.max(top - 28, floor + (top - floor) * 0.35)) speech++
  let rate = Math.min(45, Math.max(8, Math.min(speech, T * 0.95) / M))
  // cumulative emissions per class
  const cum: Float64Array[] = []
  const emission = (c: number) => {
    if (cum[c]) return cum[c]
    const a = new Float64Array(T + 1)
    for (let t = 0; t < T; t++) a[t + 1] = a[t] + EMIT * Math.max(-5, Math.min(5, Math.log(map.p[t * NCLASS + c] + 1e-4) - LOG_PRIOR[c]))
    return (cum[c] = a)
  }
  let best: MoraTiming[] = [], segments: Segment[] = [], fit = 0, total = 0
  for (let pass = 0; pass < 2; pass++) {
    const states: State[] = []
    const pause = (mora: number) => states.push({ cls: SIL, alt: -1, mora, onset: false, pause: true, mu: 0, sd: 1, max: T })
    pause(-1)
    phones.forEach((ph, i) => {
      const add = (name: string, onset: boolean, alt = -1) => {
        const [mu, sd] = durationOf(name)
        states.push({ cls: cls(name), alt, mora: i, onset, pause: false, mu: mu + Math.log(rate), sd: Math.max(0.3, sd) + 0.08, max: Math.max(12, Math.ceil(rate * (onset ? 2.2 : 5))), startAt: states[states.length - 1]?.mora !== i && anchors.has(i) ? (anchors.get(i)! - map.startSec) / STEP : undefined })
      }
      if (ph.onset) add(ph.onset, true)
      if (ph.nucleus === 'cl') add('cl', false, SIL)
      else add(ph.nucleus, false, ph.mayDevoice ? DV : -1)
      if (i === M - 1 || br[i]) pause(i)
    })
    const S = states.length, NEG = -1e12
    // cumulative: lifts the first and last 60 ms to a neutral score where they don't sound like silence
    const rest = new Float64Array(T + 1), quietFit = emission(SIL)
    for (let t = 0; t < T; t++) rest[t + 1] = rest[t] + (t < 8 || t >= T - 8 ? Math.max(0, EMIT * 0.3 - (quietFit[t + 1] - quietFit[t])) : 0)
    let prev = new Float64Array(T + 1).fill(NEG)
    prev[0] = 0
    const back: Int32Array[] = []
    for (let s = 0; s < S; s++) {
      const st = states[s], cur = new Float64Array(T + 1).fill(NEG), bk = new Int32Array(T + 1), e = emission(st.cls)
      if (st.pause) {
        const edge = st.mora < 0 || st.mora === M - 1, cost = edge ? 0 : br[st.mora] === 2 ? 0.5 : 5
        // A few words cut out of a line have a little of their neighbours at both ends, which is neither theirs nor silence.
        const spare = edge && M <= 6, em = (t: number) => e[t] + (spare ? rest[t] : 0)
        let run = NEG, from = 0
        for (let t = 0; t <= T; t++) {
          // skipping the pause, or staying in it; short pauses are unlikely
          if (t > 0) { const v = prev[t - 1] - cost - em(t - 1); if (v > run) { run = v; from = t - 1 } }
          const stay = run + em(t) - (t - from < 5 && !spare ? 1 : 0)
          if (stay > prev[t]) { cur[t] = stay; bk[t] = from } else { cur[t] = prev[t]; bk[t] = t }
        }
      } else {
        const alt = st.alt >= 0 ? emission(st.alt) : undefined, dur = new Float64Array(st.max + 1)
        for (let d = 1; d <= st.max; d++) { const z = (Math.log(d) - st.mu) / st.sd; dur[d] = -Math.min(0.5 * z * z, 4 + Math.abs(z)) }
        for (let a = 0; a < T; a++) {
          let p = prev[a]
          if (p <= NEG / 2) continue
          if (st.startAt !== undefined) p -= Math.min(5, 0.5 * ((a - st.startAt) / 14) ** 2)
          for (let d = 1, lim = Math.min(st.max, T - a); d <= lim; d++) {
            let em = e[a + d] - e[a]
            if (alt) em = Math.max(em, alt[a + d] - alt[a])
            const v = p + em + dur[d]
            if (v > cur[a + d]) { cur[a + d] = v; bk[a + d] = a }
          }
        }
      }
      back.push(bk); prev = cur
    }
    if (prev[T] <= NEG / 2) return { timings: spread(M, map), segments: [], fit: -1, total: -Infinity }
    const out: MoraTiming[] = Array.from({ length: M }, () => ({ start: -1, end: -1 }))
    total = prev[T]
    let t = T, gain = 0, frames = 0
    segments = []
    for (let s = S - 1; s >= 0; s--) {
      const a = back[s][t], st = states[s]
      if (!st.pause) {
        if (out[st.mora].end < 0) out[st.mora].end = t
        out[st.mora].start = a
        segments.unshift({ cls: st.cls, mora: st.mora, onset: st.onset, mayDevoice: st.alt === DV, from: a, to: t })
        gain += emission(st.cls)[t] - emission(st.cls)[a]; frames += t - a
      }
      t = a
    }
    fit = frames ? gain / EMIT / frames : -1
    const spoken = out.reduce((s, m) => s + m.end - m.start, 0) / M
    best = out.map((m) => ({ start: map.startSec + m.start * STEP, end: map.startSec + m.end * STEP }))
    if (Math.abs(Math.log(spoken / rate)) < 0.12) break
    rate = Math.min(60, Math.max(6, spoken))
  }
  return { timings: best, segments, fit, total }
}
/** Last resort for hopeless input: even spacing. */
const spread = (M: number, map: PhoneMap): MoraTiming[] => {
  const len = (map.frames * STEP) / M
  return Array.from({ length: M }, (_, i) => ({ start: map.startSec + i * len, end: map.startSec + (i + 1) * len }))
}

export function alignMorae(line: LineText, track: PitchTrack, start: number, end: number, words?: CueWord[], samples?: Float32Array): MoraTiming[] {
  return alignLine(line, phoneMap(sliceTrack(track, start - 0.2, end + 0.2), start, end, samples), words).timings
}
