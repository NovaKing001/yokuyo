/**
 * Compares a take with the original line.
 *
 * 1. Both recordings become sequences of sound probabilities (phones.ts), which don't depend on
 *    whose voice it is. Dynamic time warping over those finds what was said when; pitch is left
 *    out of it, so a pitch mistake can't disturb the timing or the other way round.
 * 2. Melody: pitch of both at matching moments, after removing the difference in voice height,
 *    a sensible difference in liveliness and part of any overall drift.
 * 3. Rhythm: when each mora starts and how long it lasts, after removing the start and the pace.
 * 4. Sound: how much each stretch resembles the expected sound. Coarse by nature, so weighted low.
 * 5. Voice, only while emulating the speaker: exactly what 2 and 3 take out, namely height, liveliness and pace.
 */
import type { CurvePoint, Grade, MoraResult, MoraTiming, PitchTrack, ScoreInput, TakeResult, VoiceMatch } from '@shared/types'
import { alignLine, breaks, type Alignment, type Segment } from './align'
import { clamp, median, quantile, stToHz } from './dsp'
import { octaveShift } from './voice'
import { feedback, type Evidence } from './feedback'
import { cls, NCLASS, phoneMap, STEP, type PhoneMap } from './phones'
import { hasBackground } from './refine'
import { robustCentre, semitoneFrames, sliceTrack, VOICED as SURE } from './track'

export interface PreparedTake { input: ScoreInput; take16: Float32Array; takeTrack: PitchTrack }
export const gradeOf = (n: number): Grade => (n >= 92 ? 'S' : n >= 82 ? 'A' : n >= 70 ? 'B' : n >= 55 ? 'C' : 'D')

const SIL = cls('sil')
/** Sounds the classifier (and a microphone) easily mix up count as partly right. */
const KIN = ['k t p cl sil', 'g d b n m r', 'n m N', 's sh ch ts', 'z j ts', 'ch j', 't ts ch', 'h hy f dv', 'i e y', 'o u w', 'dv s sh ch ts sil', 'a e', 'a o'].map((g) => g.split(' ').map(cls))
const kinship = (() => {
  const m = new Float32Array(NCLASS * NCLASS)
  for (const g of KIN) for (const a of g) for (const b of g) m[a * NCLASS + b] = 0.45
  for (let i = 0; i < NCLASS; i++) m[i * NCLASS + i] = 1
  return m
})()
const VOWELS = ['a', 'i', 'u', 'e', 'o', 'N'].map(cls)
const VOICED = new Set(['a', 'i', 'u', 'e', 'o', 'N', 'g', 'z', 'j', 'd', 'n', 'b', 'm', 'y', 'r', 'w'].map(cls))

/** Does a frame sound like speech? */
function speech(m: PhoneMap): (i: number) => boolean {
  const top = quantile(m.db, 0.95), floor = quantile(m.db, 0.05), thr = Math.max(top - 32, Math.min(floor + 7, top - 12))
  return (i) => m.db[i] > thr && m.p[i * NCLASS + SIL] < 0.6
}
/** Frame where the first pause of at least `min` frames begins; the end when there is none. */
function pauseAfter(m: PhoneMap, from: number, min: number): number {
  const on = speech(m)
  for (let i = from, quiet = 0, said = false; i < m.frames; i++) { if (on(i)) { said = true; quiet = 0 } else if (said && ++quiet >= min) return i + 1 - quiet }
  return m.frames
}
/** First and last frame that sound like speech. */
function extent(m: PhoneMap): [number, number] | null {
  const on = speech(m)
  let from = -1, to = -1
  for (let i = 0, run = 0; i < m.frames; i++) { run = on(i) ? run + 1 : 0; if (run >= 6) { if (from < 0) from = i - 5; to = i + 1 } }
  return from < 0 ? null : [Math.max(0, from - 8), Math.min(m.frames, to + 8)]
}

interface Warp { /** take frame for each reference frame, NaN where nothing matched */ at: Float64Array; cost: Float64Array; /** price of the whole fit */ total: number }
/**
 * Open-ended DTW of reference frames [r0, r1) against take frames [t0, t1). Either end may be left
 * unmatched for a price (`miss` per frame of the original), so stopping early shows up as missing speech and not as a stretched ending.
 */
function warp(R: Float32Array, rdb: Float32Array, rv: Float32Array, r0: number, r1: number, T: PhoneMap, t0: number, t1: number, miss = 1.9): Warp {
  const stride = r1 - r0 > 1100 ? 2 : 1, n = Math.max(2, Math.floor((r1 - r0) / stride)), m = Math.max(2, Math.floor((t1 - t0) / stride))
  const SKIP_R = miss * stride, SKIP_T = 0.5 * stride, STEP_COST = 0.22, NEG = 1e15
  const tdbTop = quantile(T.db.subarray(t0, t1), 0.9), rdbTop = quantile(rdb.subarray(r0, r1), 0.9)
  const tp = new Float32Array(m * NCLASS), rp = new Float32Array(n * NCLASS)
  // Related sounds are cheap to match: a whispered す against s, a closure against silence
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let c = 0; c < NCLASS; c++) { const v = R[(r0 + i * stride) * NCLASS + c]; if (v > 0.01) for (let k = 0; k < NCLASS; k++) rp[i * NCLASS + k] = Math.max(rp[i * NCLASS + k], v * kinship[c * NCLASS + k]) }
    for (let k = 0; k < NCLASS; k++) sum = Math.max(sum, rp[i * NCLASS + k])
    for (let k = 0; k < NCLASS; k++) rp[i * NCLASS + k] /= sum || 1
  }
  // Only a few sounds are likely at any moment; skipping the rest makes this several times faster.
  const likely = Array.from({ length: n }, (_, i) => { const o: number[] = []; for (let k = 0; k < NCLASS; k++) if (rp[i * NCLASS + k] > 0.04) o.push(k); return o })
  for (let j = 0; j < m; j++) for (let k = 0; k < NCLASS; k++) tp[j * NCLASS + k] = 0.9 * T.p[(t0 + j * stride) * NCLASS + k] + 0.1 / NCLASS
  const local = (i: number, j: number) => {
    const a = i * NCLASS, b = j * NCLASS
    let s = 1e-3
    for (const k of likely[i]) s += rp[a + k] * tp[b + k]
    const de = Math.abs(clamp(rdb[r0 + i * stride] - rdbTop, -30, 5) - clamp(T.db[t0 + j * stride] - tdbTop, -30, 5))
    return (Math.min(3.2, -Math.log(Math.min(1, s))) + 0.03 * de + 0.4 * Math.abs(rv[r0 + i * stride] - T.voiced[t0 + j * stride])) * stride
  }
  let prev = new Float64Array(m + 1), cur = new Float64Array(m + 1)
  const back = new Uint8Array((n + 1) * (m + 1)), costs = new Float32Array(n * m)
  for (let j = 0; j <= m; j++) { prev[j] = j * SKIP_T; back[j] = 4 }
  let best = prev[m] + n * SKIP_R, bi = 0, bj = 0
  for (let i = 1; i <= n; i++) {
    cur[0] = i * SKIP_R; back[i * (m + 1)] = 4
    for (let j = 1; j <= m; j++) {
      // Nobody speaks more than about 2.5 times faster or slower than the original.
      const c = (costs[(i - 1) * m + j - 1] = local(i - 1, j - 1))
      const d = prev[j - 1], u = prev[j] + STEP_COST * stride, l = cur[j - 1] + STEP_COST * stride
      const fresh = Math.min((i - 1) * SKIP_R + (j - 1) * SKIP_T, NEG)
      let v = d, how = 1
      if (u < v) { v = u; how = 2 }
      if (l < v) { v = l; how = 3 }
      if (fresh < v - 1e-9) { v = fresh; how = 4 }
      cur[j] = v + c; back[i * (m + 1) + j] = how
      const total = cur[j] + (n - i) * SKIP_R + (m - j) * SKIP_T
      if (total < best) { best = total; bi = i; bj = j }
    }
    ;[prev, cur] = [cur, prev]
  }
  const sum = new Float64Array(n), cnt = new Float64Array(n), low = new Float64Array(n).fill(NaN)
  for (let i = bi, j = bj; i > 0 && j > 0;) {
    const c = costs[(i - 1) * m + j - 1] / stride
    sum[i - 1] += j - 1; cnt[i - 1]++; low[i - 1] = Number.isNaN(low[i - 1]) ? c : Math.min(low[i - 1], c)
    const how = back[i * (m + 1) + j]
    if (how === 4) break
    if (how === 1) { i--; j-- } else if (how === 2) i--; else j--
  }
  const at = new Float64Array(r1).fill(NaN), cost = new Float64Array(r1).fill(NaN)
  for (let i = 0; i < n; i++) if (cnt[i]) for (let s = 0; s < stride; s++) { at[r0 + i * stride + s] = t0 + (sum[i] / cnt[i]) * stride + s; cost[r0 + i * stride + s] = low[i] }
  // Light smoothing takes out the staircase
  const sm = at.slice()
  for (let i = r0; i < r1; i++) { if (Number.isNaN(at[i])) continue; let a = 0, c = 0; for (let k = -3; k <= 3; k++) { const v = at[i + k]; if (v !== undefined && !Number.isNaN(v) && !Number.isNaN(at[i - k])) { a += v; c++ } } if (c) sm[i] = a / c }
  return { at: sm, cost, total: best }
}

/**
 * Speaking along, a learner who is behind is still saying the end of the line before when a recording
 * starts. Returns the second where that ends, or 0 when the first words are this line's own.
 * `due`: when the line starts in the take. `alone(from)`: price of the fit without anything before a frame.
 */
function carriedOver(T: PhoneMap, W: Warp, [r0, r1]: [number, number], tEnd: number, alone: (from: number) => number, due: number, rate: number, behind: number): number {
  const on = speech(T)
  let first = 0
  while (first < T.frames && !on(first)) first++
  // Only what was running when the recording began; then also what follows it before this line can have been reached.
  if (first === T.frames || first * STEP > (behind ? due + 1 : 0.15)) return 0
  const end = pauseAfter(T, first, Math.round(0.2 / Math.max(rate, 0.66) / STEP))
  let own = 0, all = 0, from = -1
  const early: number[] = []
  for (let f = r0; f < r1; f++) if (!Number.isNaN(W.at[f])) { all++; if (W.at[f] < end) { own++; if (from < 0) from = f; early.push(due + ((f - r0) * STEP) / rate - W.at[f] * STEP) } }
  if (own) {
    // How much better the line fits with these words than without, per frame they explain: about 2 for its own words, 1 for others
    const gain = ((end < tEnd - 6 ? alone(end) : (r1 - r0) * 1.9) - W.total + end * 0.5) / own
    // Its own words start at its beginning, not far ahead of the original, and lead on to the rest.
    const begins = from - r0 < (r1 - r0) * 0.1 && median(early) < 0.9
    if (gain > 1.45 || (begins && (gain > 1.1 || all > (r1 - r0) * (first * STEP > due ? 0.5 : 0.65)))) return 0
  }
  return (end + 2) * STEP
}

/** Pitch at time t (track clock), linear between voiced frames; NaN when unvoiced. */
function sampler(track: PitchTrack, st: Float64Array) {
  return (t: number) => {
    const p = (t - track.startSec) / track.hopSec, i = Math.floor(p), a = st[i], b = st[i + 1]
    if (a === undefined) return NaN
    if (b === undefined || Number.isNaN(b)) return p - i < 0.6 ? a : NaN
    if (Number.isNaN(a)) return p - i > 0.4 ? b : NaN
    return Math.abs(b - a) > 6 ? (p - i < 0.5 ? a : b) : a + (b - a) * (p - i)
  }
}
const fall = (x: number, half: number, power = 2.2) => 100 / (1 + (Math.max(0, x) / half) ** power)
const wmean = (v: number[], w: number[]) => { let a = 0, b = 0; for (let i = 0; i < v.length; i++) { a += v[i] * w[i]; b += w[i] } return b ? a / b : 0 }
function wmedian(v: number[], w: number[]): number {
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), half = w.reduce((a, b) => a + b, 0) / 2
  let s = 0
  for (const i of o) { s += w[i]; if (s >= half) return v[i] }
  return 0
}

/**
 * Speaking along over loudspeakers, the microphone hears the original too. Is it all there is in the take? No learner
 * hits the very same pitch at the very same moments all through a line, so that gives it away, and at normal speed the waves themselves agree as well.
 * `refAt` and `takeAt`: pitch in semitones; `due`: where the line starts in the take without any delay.
 */
function onlyOriginal(input: ScoreInput, take16: Float32Array, refAt: (t: number) => number, takeAt: (t: number) => number, due: number, rate: number): boolean {
  const { start, end, referenceSamples: ref } = input, at: number[] = [], st: number[] = []
  for (let t = start; t < end; t += 0.01) { const v = refAt(t); if (!Number.isNaN(v)) { at.push(due + (t - start) / rate); st.push(v) } }
  if (at.length < 25) return false
  let best = 0, delay = 0
  for (let d = -0.1; d <= 0.6; d += 0.01) {
    let same = 0
    for (let i = 0; i < at.length; i++) if (Math.abs(takeAt(at[i] + d) - st[i]) < 0.35) same++
    if (same > best) { best = same; delay = d }
  }
  const share = best / at.length
  if (rate !== 1 || !ref) return share > 0.8 && !input.settings.songMode
  if (share < 0.55) return false
  const n = Math.min(ref.length, 64000), from = (ref.length - n) >> 1, x = ref.subarray(from, from + n)
  let ex = 0, most = 0
  for (const v of x) ex += v * v
  for (let k = Math.round((due + delay - 0.03) * 16000), last = k + 960; k <= last; k += 2) {
    let xy = 0, ey = 0
    for (let i = 0; i < n; i++) { const v = take16[from + k + i] ?? 0; xy += x[i] * v; ey += v * v }
    most = Math.max(most, Math.abs(xy) / Math.sqrt(ex * ey + 1e-12))
  }
  return most > 0.25
}

function nothing(problem: NonNullable<TakeResult['problem']>, text: string, original: CurvePoint[], count: number, yours: CurvePoint[] = []): TakeResult {
  return {
    total: 0, grade: 'D', parts: { melody: 0, rhythm: 0, sound: 0 }, original, yours, yoursAligned: [],
    morae: Array.from({ length: count }, (_, index) => ({ index, verdict: 'unscored' as const })), notes: [{ severity: 'fix', text }], problem,
  }
}

let memo: { key: string; map: PhoneMap; aligned?: Alignment } | undefined

export const score = (take: PreparedTake): TakeResult => grade(take, 0)
/** `behind`: seconds already cut from the front of the take, because they held the end of the line before. */
function grade({ input, take16, takeTrack }: PreparedTake, behind: number): TakeResult {
  const { reference, start, end, line, settings } = input
  const song = settings.songMode, tol = 1.35 - 0.7 * clamp(settings.strictness, 0, 1), rate = input.rate && input.rate > 0 ? input.rate : 1
  const moraCount = line?.morae.length ?? 0, it = line?.tokens.filter((t) => t.moraCount).length === 1 ? 'word' : 'line'
  const refSt = semitoneFrames(reference, song), refAt = sampler(reference, refSt)
  const round = (x: number) => Math.round(x * 1000) / 1000
  const curve = (st: Float64Array, track: PitchTrack, centre: number, time: (t: number) => number, lo = -Infinity, hi = Infinity) => {
    const out: CurvePoint[] = []
    for (let i = 0; i < st.length; i++) { const t = time(track.startSec + i * track.hopSec); if (t >= lo && t <= hi) out.push({ t: round(t), st: Number.isNaN(st[i]) ? null : round(st[i] - centre) }) }
    return out
  }
  const inLine = refSt.map((v, i) => { const t = reference.startSec + i * reference.hopSec; return t >= start && t <= end ? v : NaN })
  const refCentre = robustCentre(inLine)
  const original = curve(inLine, reference, Number.isNaN(refCentre) ? 0 : refCentre, (t) => t - start, 0, end - start)
  // One word can be a single short kana, so what counts as enough voice shrinks with the length.
  const refVoiced = inLine.filter((v) => !Number.isNaN(v)).length * reference.hopSec, enough = Math.min(0.15, (end - start) * 0.15)
  if (refVoiced < enough) return nothing('no-reference', 'There is no clear voice in this part of the original, so there is nothing to compare with. Try another line.', original, moraCount)

  /** The same take from `sec` on. */
  const without = (sec: number): TakeResult => {
    const from = Math.round(sec / takeTrack.hopSec), cut = from * takeTrack.hopSec, { samples, sampleRate } = input.take, own = samples.subarray(Math.round(cut * sampleRate))
    const rest = grade({
      input: { ...input, takeOffset: input.takeOffset! - cut, take: { samples: own, sampleRate, durationSec: own.length / sampleRate, peak: own.reduce((a, b) => Math.max(a, Math.abs(b)), 0) } },
      take16: take16.subarray(Math.round(cut * 16000)), takeTrack: { ...takeTrack, hz: takeTrack.hz.subarray(from), confidence: takeTrack.confidence.subarray(from), energyDb: takeTrack.energyDb.subarray(from) },
    }, behind + cut)
    for (const m of rest.morae) if (m.takeStart !== undefined) { m.takeStart = round(m.takeStart + cut); m.takeEnd = round(m.takeEnd! + cut) }
    return rest
  }
  const tooLate = () => nothing('no-voice', 'You were still saying the line before, so this one is not in the recording. Slow the original down if there is too little time.', original, moraCount)

  // ───────── Is there a take? ─────────
  let peak = 0, clipped = 0, loud = 0
  for (const v of take16) peak = Math.max(peak, Math.abs(v))
  // Count on the original samples: resampling rounds clipped tops off.
  const raw = input.take.samples, rawPeak = input.take.peak || peak
  for (let i = 1; i < raw.length - 1; i++) { const a = Math.abs(raw[i]); if (a > rawPeak * 0.2) loud++; if (rawPeak > 0.95 && a > rawPeak * 0.985 && Math.abs(raw[i - 1]) > rawPeak * 0.985 && Math.abs(raw[i + 1]) > rawPeak * 0.985) clipped++ }
  const clipShare = loud ? clipped / loud : 0
  const T = phoneMap(takeTrack, 0, take16.length / 16000, take16)
  const takeSt = semitoneFrames(takeTrack, song), takeAt = sampler(takeTrack, takeSt), takeCentre = robustCentre(takeSt)
  const level = quantile(T.db, 0.97), pitched = takeSt.filter((v) => !Number.isNaN(v)).length * takeTrack.hopSec
  // The curve leaves out voiced stretches under 50 ms, which can be all there is of one short kana.
  const voicedSec = moraCount && moraCount <= 3 ? Math.max(pitched, takeTrack.confidence.reduce((n, c, i) => n + (c >= SURE && takeTrack.energyDb[i] > level - 30 ? 1 : 0), 0) * takeTrack.hopSec) : pitched
  if (behind && (level < -52 || voicedSec < enough)) return tooLate()
  if (level < -52 || take16.length < 1600) return nothing('too-quiet', 'The recording is almost silent. Move closer to the microphone or choose another one in Settings.', original, moraCount)
  if (voicedSec < enough) return nothing('no-voice', `No voice was found in the recording. Say the ${it} out loud, in your normal speaking voice.`, original, moraCount)
  const played = input.takeOffset ?? input.playedAt
  if (played !== undefined && !behind && onlyOriginal(input, take16, refAt, takeAt, played, rate)) return nothing('only-original', 'The microphone heard the original, but not you. Use headphones or turn the original down, then speak along.', original, moraCount)
  if (clipShare > 0.2) return nothing('clipped', 'The recording is too loud and distorted to grade. Turn the microphone level down or move back a little.', original, moraCount)

  // ───────── Sounds of the original ─────────
  // Repeated takes of one line are the normal case, so the work on the original is kept.
  const key0 = `${start}|${end}|${line?.text}|${input.referenceSamples?.length}|${input.words?.length}|${reference.startSec}|${reference.energyDb.slice(0, 400).reduce((a, b) => a * 0.99 + b, 0)}`
  if (memo?.key !== key0) { const map = phoneMap(reference, start, end, input.referenceSamples); memo = { key: key0, map, aligned: line && moraCount ? alignLine(line, map, input.words) : undefined } }
  const Rm = memo.map
  const N = Rm.frames, R = Rm.p.slice()
  const aligned = memo.aligned
  const segments: Segment[] = aligned?.segments ?? []
  // Where the text is known it says what the sound should be, which helps when music covers the original.
  const trust = input.referenceSamples ? 0.5 : 0.85
  if (segments.length) {
    const seg = new Int32Array(N).fill(-1)
    segments.forEach((s, k) => seg.fill(k, s.from, s.to))
    for (let i = 0; i < N; i++) {
      const s = segments[seg[i]], c = s ? s.cls : SIL
      for (let k = 0; k < NCLASS; k++) R[i * NCLASS + k] *= 1 - trust
      const dv = s?.mayDevoice ? cls('dv') : -1
      if (dv >= 0) { R[i * NCLASS + dv] += trust / 2; R[i * NCLASS + c] += trust / 2 } else R[i * NCLASS + c] += trust
    }
  }
  const rExt: [number, number] | null = segments.length ? [segments[0].from, segments[segments.length - 1].to] : extent(Rm)
  const tExt = extent(T)
  if (!rExt || rExt[1] - rExt[0] < (moraCount ? Math.min(12, moraCount * 4) : 12)) return nothing('no-reference', 'There is no clear voice in this part of the original, so there is nothing to compare with. Try another line.', original, moraCount)
  if (!tExt && behind) return tooLate()
  if (!tExt) return nothing('no-voice', `No voice was found in the recording. Say the ${it} out loud, in your normal speaking voice.`, original, moraCount)

  // A word or two said on its own is likely to be there from end to end, even when its edges sound different.
  const missing = moraCount && moraCount <= 6 && input.takeOffset === undefined ? 2.6 : 1.9
  const W = warp(R, Rm.db, Rm.voiced, rExt[0], rExt[1], T, tExt[0], tExt[1], missing)
  if (input.takeOffset !== undefined) {
    const cut = carriedOver(T, W, rExt, tExt[1], (from) => warp(R, Rm.db, Rm.voiced, rExt[0], rExt[1], T, from, tExt[1]).total, input.takeOffset + settings.latencyMs / 1000, rate, behind)
    if (cut) return without(cut)
  }

  // A subtitle often ends in the middle of the last kana. Such a fragment is too short to decide the
  // fit, so when the voice simply goes on there, it counts as matched.
  let last = rExt[1] - 1
  while (last > rExt[0] && Number.isNaN(W.at[last])) last--
  if (last < rExt[1] - 1 && rExt[1] - 1 - last <= 6) {
    const on = speech(T), more = Array.from({ length: rExt[1] - 1 - last }, (_, k) => W.at[last] + k + 1)
    if (more.every((at) => Math.round(at) < T.frames && on(Math.round(at)))) more.forEach((at, k) => { W.at[last + 1 + k] = at })
  }

  // ───────── Units: morae, or 130 ms pieces when there is no text ─────────
  type Unit = MoraTiming & { from: number; to: number; pauseBefore: boolean }
  const units: Unit[] = []
  if (segments.length) {
    aligned!.timings.forEach((m, i) => { const from = Math.round((m.start - start) / STEP), to = Math.round((m.end - start) / STEP); units.push({ ...m, from, to, pauseBefore: i > 0 && from > units[i - 1].to + 3 }) })
  } else {
    const len = 16, top = quantile(Rm.db, 0.95)
    let gap = false
    for (let i = rExt[0]; i + len <= rExt[1]; i += len) {
      let sound = 0
      for (let f = i; f < i + len; f++) if (Rm.db[f] > top - 28 && Rm.p[f * NCLASS + SIL] < 0.6) sound++
      if (sound < len / 2) { gap = true; continue }
      units.push({ from: i, to: i + len, start: start + i * STEP, end: start + (i + len) * STEP, pauseBefore: gap && units.length > 0 }); gap = false
    }
  }
  const M = units.length
  /** take time in seconds at a reference frame */
  const takeTime = (f: number) => { for (let k = 0; k < 6; k++) { const a = W.at[f + k] ?? NaN, b = W.at[f - k] ?? NaN; if (!Number.isNaN(a)) return (a - k) * STEP; if (!Number.isNaN(b)) return (b + k) * STEP } return NaN }

  const owner: (Segment | undefined)[] = new Array(N).fill(undefined)
  for (const g of segments) owner.fill(g, g.from, g.to)
  /** Voiced frames of the original in a unit, the ones a melody can be compared on. */
  const sung = (i: number) => { const o: number[] = []; for (let f = units[i].from; f < units[i].to; f++) if ((!owner[f] || VOICED.has(owner[f]!.cls)) && !Number.isNaN(refAt(start + f * STEP))) o.push(f); return o }
  const paired = (f: number) => !Number.isNaN(W.at[f] ?? NaN) && !Number.isNaN(takeAt(W.at[f] * STEP))
  /** How well the text fits the recording of a word on its own, whatever the original sounds like: about 1.6 for its own kana, -0.6 for others */
  let textFit: number | undefined
  // In a word on its own the fit can leave out just the kana that is said wrong, and what is left looks fine.
  // When the text placed in the recording directly shows a voice there, that placing decides instead.
  if (line && segments.length && M <= 6 && input.takeOffset === undefined) {
    const direct = alignLine(line, { ...T, frames: tExt[1] - tExt[0], startSec: tExt[0] * STEP, p: T.p.subarray(tExt[0] * NCLASS, tExt[1] * NCLASS), db: T.db.subarray(...tExt), voiced: T.voiced.subarray(...tExt) })
    textFit = direct.fit
    /** Moments of the take the fit makes any use of */
    const used = new Set<number>()
    for (const at of W.at) if (!Number.isNaN(at)) for (let k = -2; k <= 2; k++) used.add(Math.round(at) + k)
    /** Said once; with several tries in one recording, the voice left over is another try. */
    const once = tExt[1] - tExt[0] < (rExt[1] - rExt[0]) * 2.5
    const spots = units.map((u, i) => {
      let a = direct.timings[i].start / STEP, b = direct.timings[i].end / STEP
      const ref = sung(i), mine: number[] = []
      // Nothing comes before the first kana or after the last, so a voice just outside is still theirs.
      for (let j = Math.ceil(i ? a : a - 10); j < (i < M - 1 ? b : b + 10); j++) if (!Number.isNaN(takeAt(j * STEP))) mine.push(j)
      if (mine.length) { a = Math.min(a, mine[0]); b = Math.max(b, mine[mine.length - 1] + 1) }
      const lost = ref.length >= 5 && mine.length >= 5 && (ref.filter(paired).length < Math.max(3, ref.length * 0.4) || (once && mine.filter((j) => used.has(j)).length < mine.length * 0.3 && !ref.some((f) => paired(f) && W.at[f] < b)))
      // voice onto voice, the rest in proportion
      const knots: [number, number][] = ref.length >= 5 && mine.length >= 5 ? [[u.from, a], [ref[0], mine[0]], [ref[ref.length - 1], mine[mine.length - 1]], [u.to, b]] : [[u.from, a], [u.to, b]]
      return { lost, knots }
    })
    if (direct.fit > 0.2 && spots.some((x) => x.lost)) units.forEach((u, i) => {
      const { knots } = spots[i]
      for (let f = u.from; f < u.to; f++) { let k = 1; while (k < knots.length - 1 && f > knots[k][0]) k++; const [x0, y0] = knots[k - 1], [x1, y1] = knots[k]; W.at[f] = clamp(x1 > x0 ? y0 + ((f - x0) / (x1 - x0)) * (y1 - y0) : y1, 0, T.frames - 1) }
    })
  }

  // In a longer line the fit can also leave out a kana whose vowel came out unclear, although a voice is plainly there.
  // When what is left between its neighbours is about as long as the kana should be, that is where it is.
  if (segments.length && M > 6) {
    const on = speech(T), matched = units.map((u) => { let n = 0; for (let f = u.from; f < u.to; f++) if (!Number.isNaN(W.at[f] ?? NaN)) n++; return n >= (u.to - u.from) * 0.5 })
    const found = matched.filter(Boolean).length
    for (let i = 0; i < M; i++) {
      if (matched[i]) continue
      let j = i
      while (j + 1 < M && !matched[j + 1]) j++
      if (j - i < 3 && found >= M * 0.6) {
        const before = i ? takeTime(units[i - 1].to - 1) / STEP : tExt[0], after = j + 1 < M ? takeTime(units[j + 1].from) / STEP : tExt[1]
        // Speaking along, the voice before the first kana and after the last can belong to other lines.
        const outside = input.takeOffset !== undefined && (i === 0 || j === M - 1)
        let a = Math.max(0, Math.round(before)), b = Math.min(T.frames, Math.round(after)), sound = 0
        while (a < b && !on(a)) a++
        while (b > a && !on(b - 1)) b--
        for (let k = a; k < b; k++) if (on(k) && !Number.isNaN(takeAt(k * STEP))) sound++
        const from = units[i].from, to = units[j].to, want = to - from
        if (!outside && sound >= want * 0.45 && b - a <= want * 2.6) for (let f = from; f < to; f++) W.at[f] = a + ((f - from) / want) * (b - 1 - a)
      }
      i = j
    }
  }

  /** っ and whispered vowels are nearly silent by nature */
  const quiet = (i: number) => segments.some((g) => g.mora === i && !g.onset && (g.mayDevoice || g.cls === cls('cl')))
  // ───────── Which units were said, and how alike they sound ─────────
  const alike = new Float64Array(M), present: boolean[] = []
  // A て cut off right after its t is mostly silence in the original too, so nothing louder can be asked for.
  const rLevel = quantile(Rm.db, 0.97), faint = (u: Unit) => { let n = 0; for (let f = u.from; f < u.to; f++) if (Rm.db[f] > rLevel - 35) n++; return n <= (u.to - u.from) / 4 }
  units.forEach((u, i) => {
    let s = 0, n = 0, matched = 0, loudN = 0
    const near = (f: number, c: number) => {
      // best agreement within ±3 frames of the matching moment
      let best = 0
      const at = Math.round(W.at[f])
      for (let j = Math.max(0, at - 3); j <= Math.min(T.frames - 1, at + 3); j++) { let v = 0; for (let k = 0; k < NCLASS; k++) v += kinship[c * NCLASS + k] * T.p[j * NCLASS + k]; if (v > best) best = v }
      return best
    }
    for (let f = u.from; f < u.to; f++) {
      if (Number.isNaN(W.at[f] ?? NaN)) continue
      matched++
      if (T.db[Math.round(W.at[f])] > level - 35) loudN++
      const g = owner[f]
      if (g) {
        let v = g.mayDevoice ? Math.max(near(f, g.cls), near(f, cls('dv'))) : near(f, g.cls)
        // In a word or two each sound weighs a lot, so what the classifier hears in the original counts as right too.
        if (M <= 6 && input.referenceSamples) { let e = 0; for (let c = 0; c < NCLASS; c++) { const q = Rm.p[f * NCLASS + c]; if (q > 0.05) e += q * near(f, c) } v = Math.max(v, e) }
        s += v
      }
      else for (let c = 0; c < NCLASS; c++) { const v = R[f * NCLASS + c]; if (v > 0.05) s += v * near(f, c) }
      n++
    }
    alike[i] = n ? s / n : 0
    const took = takeTime(u.to) - takeTime(u.from)
    present.push(matched >= (u.to - u.from) * 0.5 && (took > 0.02 || u.to - u.from < 5) && (loudN > 0 || quiet(i) || faint(u)))
  })

  units.forEach((_, i) => { if (!present[i] && quiet(i) && (present[i - 1] || i === 0) && (present[i + 1] || i === M - 1)) present[i] = true })

  // ───────── Pace and rhythm ─────────
  const t0 = units.map((u) => takeTime(u.from) * rate), t1 = units.map((u) => takeTime(u.to) * rate)
  const r0 = units.map((u) => u.from * STEP), r1 = units.map((u) => u.to * STEP)
  const use = units.map((_, i) => i).filter((i) => present[i] && Number.isFinite(t0[i]) && Number.isFinite(t1[i]))
  if (use.length < Math.max(M <= 3 ? 1 : 2, M * 0.12)) {
    if (behind) return tooLate()
    const r = nothing('no-voice', `The recording does not contain this ${it}. Listen once more, then say the whole ${it}.`, original, moraCount, curve(takeSt, takeTrack, takeCentre, (t) => t * rate))
    r.problem = undefined
    r.morae = r.morae.map((m) => ({ ...m, verdict: 'missed' }))
    r.total = 5
    return r
  }
  // ───────── Where each mora is in the recording ─────────
  // The fit above may leave out an unclear beginning or end. When (nearly) every kana was found, placing the text
  // in the recording directly is more exact; it is only believed where the two agree on the whole.
  let own: MoraTiming[] | undefined
  if (line && segments.length && use.length >= M * 0.85) {
    const shared = input.takeOffset !== undefined, a = shared ? clamp(Math.round(takeTime(units[use[0]].from) / STEP) - 30, tExt[0], tExt[1] - 1) : tExt[0], b = shared ? clamp(Math.round(takeTime(units[use[use.length - 1]].to) / STEP) + 40, a + 1, tExt[1]) : tExt[1]
    const fit = alignLine(line, { ...T, frames: b - a, startSec: a * STEP, p: T.p.subarray(a * NCLASS, b * NCLASS), db: T.db.subarray(a, b), voiced: T.voiced.subarray(a, b) })
    if (fit.fit > 0.4 && median(use.map((i) => Math.abs(fit.timings[i].start - takeTime(units[i].from)))) < 0.08) own = fit.timings
  }
  const hush = (j: number) => T.db[j] < level - 26 || T.p[j * NCLASS + SIL] > 0.7
  const place = new Map<number, [number, number]>()
  let placed = 0
  /** Does frame j still sound like the vowel or consonant of a segment? The fit may leave out the ends of long sounds. */
  const same = (j: number, g?: Segment) => { if (!g || hush(j)) return false; let v = 0; for (let k = 0; k < NCLASS; k++) if (kinship[g.cls * NCLASS + k] > 0) v += T.p[j * NCLASS + k]; return v > 0.5 }
  if (segments.length) units.forEach((u, i) => {
    if (!present[i]) return
    const before = placed
    let a = Math.round((own?.[i].start ?? takeTime(u.from)) / STEP), b = Math.round((own?.[i].end ?? takeTime(u.to)) / STEP)
    // A whispered vowel may have no match of its own: it sits between its neighbours.
    if (!Number.isFinite(a)) a = before
    if (!Number.isFinite(b)) { const next = i + 1 < M ? takeTime(units[i + 1].from) / STEP : NaN; b = Number.isFinite(next) ? Math.round(next) : a + u.to - u.from }
    // A breath between two kana belongs to neither.
    if (!quiet(i)) { let run = 0; for (let j = b - 1; j > a + 3 && hush(j); j--) run++; if (run > 5) b -= run - 1; run = 0; for (let j = a; j < b - 4 && hush(j); j++) run++; if (run > 5) a += run - 1 }
    if (!own && i === M - 1) for (let k = 0; k < 40 && b < T.frames && same(b, segments[segments.length - 1]); k++) b++
    if (!own && i === 0) for (let k = 0; k < 25 && a > 0 && same(a - 1, segments[0]); k++) a--
    a = clamp(a, before, T.frames - 1); b = clamp(b, a + 1, T.frames)
    place.set(i, [a, b]); placed = b
  })
  // A vowel said on its own, set apart from the next kana, is easily counted to that kana: う in このうつり. But つ
  // can't begin with a voice, so a voiced stretch before its hiss belongs to the う.
  const pitchedAt = (j: number) => !Number.isNaN(takeAt(j * STEP))
  for (let i = 0; i < M - 1; i++) {
    const p = place.get(i), q = place.get(i + 1), on = segments.find((g) => g.mora === i + 1 && g.onset)
    if (!p || !q || !on || VOICED.has(on.cls) || segments.some((g) => g.mora === i && g.onset)) continue
    let own = 0
    for (let j = p[0]; j < p[1]; j++) if (pitchedAt(j)) own++
    if (own >= 4) continue
    let a = q[0]
    while (a < q[1] && !pitchedAt(a)) a++
    let b = a, more = false
    while (b < q[1] && pitchedAt(b)) b++
    for (let j = b + 4; j < q[1]; j++) if (pitchedAt(j)) more = true
    if (b - a >= 4 && more && a - q[0] < 20) { place.set(i, [own ? p[0] : Math.max(p[0], a - 2), b]); place.set(i + 1, [b, q[1]]) }
  }
  // Pace from the spoken stretches only, so that a longer breath at a comma isn't a slower voice
  const ratios: number[] = [], rw: number[] = []
  for (const i of use) { const d = r1[i] - r0[i]; for (let k = i + 2; k <= Math.min(M - 1, i + 8); k++) if (present[k] && !units.slice(i + 1, k + 1).some((u) => u.pauseBefore)) { ratios.push((t0[k] - t0[i]) / Math.max(0.05, r0[k] - r0[i])); rw.push(r0[k] - r0[i]) } if (!ratios.length) { ratios.push((t1[i] - t0[i]) / Math.max(0.03, d)); rw.push(d) } }
  const pace = clamp(wmedian(ratios, rw), 0.35, 3)
  // Offset of each unit from an even pace. Phrases after a pause get most of their own shift forgiven.
  const lag = new Float64Array(M).fill(NaN)
  const raw0 = (i: number) => t0[i] / pace - r0[i]
  /** longest silence in the take between two reference frames, seconds */
  const silence = (a: number, b: number) => { let run = 0, best = 0; for (let j = Math.max(0, Math.round(takeTime(a) / STEP)), e = Math.min(T.frames, takeTime(b) / STEP); j < e; j++) { run = T.db[j] < level - 26 || T.p[j * NCLASS + SIL] > 0.7 ? run + 1 : 0; best = Math.max(best, run) } return best * STEP }
  const extraPause = { after: -1, sec: 0 }
  let pauses = 0
  const groups: number[][] = [[]]
  for (const [k, i] of use.entries()) {
    const j = use[k - 1], jump = k ? raw0(i) - raw0(j) : 0
    // A breath where the original has none: count it once, then judge what follows on its own.
    const breath = jump > 0.15 && silence(units[j].from, units[i].from) - (units[i].pauseBefore ? r0[i] - r1[j] : 0) > 0.15
    if (breath) { pauses += jump; if (jump > extraPause.sec) { extraPause.after = j; extraPause.sec = jump } }
    if (k && (units[i].pauseBefore || breath)) groups.push([])
    groups[groups.length - 1].push(i)
  }
  const all = median(use.map(raw0))
  for (const g of groups) { if (!g.length) continue; const own = median(g.map(raw0)); for (const i of g) lag[i] = raw0(i) - own + (pauses ? 0 : 0.15 * clamp(own - all, -0.4, 0.4)) }
  const stretch = units.map((_, i) => (present[i] ? (t1[i] - t0[i]) / pace - (r1[i] - r0[i]) : NaN))
  if (extraPause.after >= 0) stretch[extraPause.after] = Math.min(stretch[extraPause.after], 0)
  // Where a line fades out is a matter of the microphone, not of timing.
  if (present[M - 1]) stretch[M - 1] = clamp(stretch[M - 1] + (stretch[M - 1] < 0 ? 0.06 : -0.06), Math.min(0, stretch[M - 1]), Math.max(0, stretch[M - 1]))
  const lagErr = Math.sqrt(wmean(use.map((i) => Math.min(0.35, Math.abs(lag[i])) ** 2), use.map(() => 1)))
  const lenErr = Math.sqrt(wmean(use.map((i) => Math.min(0.3, Math.abs(stretch[i])) ** 2), use.map(() => 1)))
  const paceOff = Math.abs(Math.log(pace))
  const timing = Math.max(0, 0.55 * lagErr + 0.6 * lenErr - 0.012)
  let rhythm = fall(timing, 0.085 * tol, 1.7) - clamp((paceOff - (M <= 2 ? 0.3 : 0.1)) * 32, 0, 14) - clamp(pauses * 25, 0, 20)

  // ───────── Melody ─────────
  const music = hasBackground(sliceTrack(reference, start, end))
  const P: { near: number[]; u: number; f: number; r: number; y: number; w: number; t: number }[] = []
  units.forEach((u, i) => {
    if (!present[i]) return
    for (let f = u.from; f < u.to; f += 1) {
      const g = owner[f]
      if (g && !VOICED.has(g.cls)) continue
      const at = W.at[f]
      if (Number.isNaN(at ?? NaN)) continue
      const r = refAt(start + f * STEP), y = takeAt(at * STEP)
      if (Number.isNaN(r) || Number.isNaN(y)) continue
      P.push({ near: [-0.04, -0.02, 0.02, 0.04].map((d) => takeAt(at * STEP + d)).filter((v) => !Number.isNaN(v)), u: i, f, r, y, w: (VOWELS.includes(g?.cls ?? VOWELS[0]) ? 1 : 0.5) * clamp(Math.min(Rm.voiced[f], T.voiced[Math.min(T.frames - 1, Math.round(at))]), 0.2, 1), t: f * STEP })
    }
  })
  const voices = units.map((_, i) => sung(i).length), P0 = voices.reduce((a, b) => a + b, 0)
  // Range and drift can't be told from an accent in two or three kana, so there the steps count as they are.
  const free = clamp((M - 3) / 4, 0, 1)
  let octave = 0, key = 0, offset = 0, gain = 1, drift = 0, rawGain = 1, spread = 0, ownSpread = 0, err = Infinity, bend = 0
  const mid = P.length ? P.reduce((s, p) => s + p.t, 0) / P.length : 0
  const w = P.map((p) => p.w)
  const model = (p: { r: number; t: number }) => offset + gain * (p.r - refCentre) + drift * (p.t - mid)
  /** Distance from the expected pitch, allowing for a peak that comes up to 40 ms early or late */
  const miss = (p: (typeof P)[number]) => { const m = model(p); let d = p.y - m; for (const y of p.near) if (Math.abs(y - m) < Math.abs(d)) d = y - m; return d }
  // One or two kana may have only a few voiced frames, or none at all, as in す.
  const wanted = M <= 3 ? clamp(Math.round(P0 * 0.5), 4, 8) : 8, tune = P.length >= wanted
  if (tune) {
    if (song) { octave = 12 * Math.round(wmedian(P.map((q) => q.y - q.r), w) / 12); for (const p of P) { p.y -= octave; p.near = p.near.map((v) => v - octave) } key = wmedian(P.map((q) => q.y - q.r), w) }
    offset = song ? refCentre : wmedian(P.map((p) => p.y - p.r), w) + refCentre
    if (song) { for (const p of P) { const d = p.y - p.r; p.y -= 12 * Math.round(d / 12) } } else for (let k = 0; k < 6; k++) {
      const rm = wmean(P.map((p) => p.r), w), ym = wmean(P.map((p) => p.y - drift * (p.t - mid)), w)
      // Large misses (a wrong accent) should not bend the fit for the rest.
      const h = P.map((p) => { const e = Math.abs(p.y - model(p)); return p.w * (e > 2 ? 2 / e : 1) })
      let a = 0, b = 0
      P.forEach((p, i) => { a += h[i] * (p.r - rm) * (p.y - drift * (p.t - mid) - ym); b += h[i] * (p.r - rm) ** 2 })
      rawGain = b > 0 ? a / b : 1
      gain = clamp(rawGain, 1 - 0.3 * free, 1.2 + 0.3 * free)
      let c = 0, d = 0
      P.forEach((p, i) => { c += h[i] * (p.t - mid) * (p.y - offset - gain * (p.r - refCentre)); d += h[i] * (p.t - mid) ** 2 })
      drift = d > 0 ? free * clamp((0.7 * c) / (d + 0.4), -1.2, 1.2) : 0
      const rest = P.map((p) => p.y - gain * (p.r - refCentre) - drift * (p.t - mid))
      offset = wmedian(rest, h)
      if (free < 1) {
        // With two kana apart, neither is the right one: share the distance instead of blaming the shorter.
        const each = units.map((_, i) => P.flatMap((p, n) => (p.u === i ? [n] : []))).filter((n) => n.length >= 3).map((n) => wmean(n.map((k) => rest[k]), n.map((k) => w[k])))
        if (each.length) offset = free * offset + (1 - free) * (each.reduce((a, b) => a + b, 0) / each.length)
      }
    }
    const rm = wmean(P.map((p) => p.r), w)
    spread = Math.sqrt(wmean(P.map((p) => (p.r - rm) ** 2), w))
    const own = wmean(P.map((p) => p.y - drift * (p.t - mid)), w)
    ownSpread = Math.sqrt(wmean(P.map((p) => Math.min(6, p.y - drift * (p.t - mid) - own) ** 2), w))
    const off = P.map((p) => Math.min(9, Math.abs(miss(p)) / gain))
    // Music behind the original puts wrong notes in its pitch: leave out the worst eighth.
    const limit = music ? quantile(off, 0.87) : Infinity
    err = Math.sqrt(wmean(off.map((e) => e ** 2), off.map((e, i) => (e <= limit ? w[i] : 0))))
  }
  // Per unit: how far off, and the original's own level
  const delta = new Float64Array(M).fill(NaN), refLevel = new Float64Array(M).fill(NaN), myLevel = new Float64Array(M).fill(NaN)
  for (let i = 0; i < M; i++) {
    const q = P.filter((p) => p.u === i)
    if (!tune) continue
    if (q.length < 3) {
      // The fit pairs too few moments of a very short kana, though both voices may have a pitch in it: compare their middles.
      const ref = sung(i), at = place.get(i), mine: number[] = []
      if (at) for (let j = at[0] - 1; j <= at[1]; j++) { const y = takeAt(j * STEP); if (!Number.isNaN(y)) mine.push(y) }
      if (ref.length < 4 || mine.length < 4) continue
      const r = median(ref.map((f) => refAt(start + f * STEP)))
      delta[i] = (median(mine) - model({ r, t: ((units[i].from + units[i].to) / 2) * STEP })) / gain
      refLevel[i] = r - refCentre; myLevel[i] = refLevel[i] + delta[i]
      continue
    }
    const ww = q.map((p) => p.w)
    delta[i] = wmean(q.map((p) => miss(p) / gain), ww)
    refLevel[i] = wmean(q.map((p) => p.r - refCentre), ww)
    myLevel[i] = refLevel[i] + delta[i]
  }
  // Movements: does the voice go the same way at each clear rise and fall?
  let moved = 0, need = 0
  for (let i = 1, last = -1; i < M; i++) {
    if (Number.isNaN(refLevel[i - 1])) { if (last < 0) continue } else last = i - 1
    if (Number.isNaN(refLevel[i])) continue
    const dr = refLevel[i] - refLevel[last], dy = myLevel[i] - myLevel[last]
    if (Math.abs(dr) < 1.2) continue
    need += Math.abs(dr); moved += Math.abs(dr) * clamp((dy / dr + 0.1) / 0.7, 0, 1)
  }
  bend = need ? moved / need : 1
  // Notes are absolute in a song, so there the scale is fixed.
  const base = song ? 2.4 : Math.max(spread, 1.8)
  const shape = fall(err / base, 0.63 * tol, 1.1)
  // A single wrong word should be felt even in a long line, so the weakest stretch counts extra.
  const local: number[] = []
  for (let i = 0; i < M; i++) { const v = [i, i + 1, i + 2].filter((k) => k < M && !Number.isNaN(delta[k])); if (v.length >= 2) local.push(Math.sqrt(v.reduce((s, k) => s + Math.min(9, Math.abs(delta[k])) ** 2, 0) / v.length)) }
  let worst = local.length ? Math.max(...local) : err
  if (music && local.length > 6) worst = quantile(local, 0.88)
  const worstScore = fall(worst / Math.max(base, 2.2), 1.3 * tol)
  let melody = tune ? song ? 0.8 * shape + 0.2 * worstScore : 0.62 * shape + 20 * bend + 0.18 * worstScore : 0

  // ───────── Sound ─────────
  const likeness = wmean(use.map((i) => alike[i]), use.map((i) => units[i].to - units[i].from))
  let sound = clamp(((likeness - 0.25) / 0.6) * 100, 0, 100)

  // On a shared clock, coming in with the original is part of the rhythm.
  const known = input.takeOffset !== undefined, first = use[0], lineOnset = r0[first]
  const shift = known ? (input.takeOffset! + settings.latencyMs / 1000) * rate : t0[first] - lineOnset
  const late = known ? t0[first] - shift - lineOnset : undefined
  if (late !== undefined) rhythm -= clamp((Math.abs(late) - 0.12) * 40, 0, 12)

  // ───────── The voice as a whole ─────────
  const voiceMatch = (): VoiceMatch => {
    const apart = offset - refCentre, shift = input.emulate!.shift === 'auto' ? octaveShift(apart) : input.emulate!.shift, height = apart - shift
    // Low and high parts of the same moments, so that a kana one of the two whispers doesn't count as a narrow voice.
    const reach = (v: number[]) => quantile(v, 0.9) - quantile(v, 0.1), theirs = reach(P.map((p) => p.r)), mine = reach(P.map((p) => p.y))
    const range = M >= 4 && theirs >= 2 ? mine / theirs : undefined
    const parts: [number, number][] = [
      [0.5, fall(Math.abs(height) - 0.7, 3.2 * tol, 1.8)],
      [0.27, fall(Math.abs(Math.log2(pace)) - 0.06, 0.42 * tol, 1.8)],
      ...(range === undefined ? [] : [[0.23, fall(Math.abs(Math.log2(clamp(range, 0.1, 10))) - 0.15, 0.75 * tol, 1.8)] as [number, number]]),
    ]
    return { score: Math.round(wmean(parts.map((p) => p[1]), parts.map((p) => p[0]))), height: round(height), shift, ...(range === undefined ? {} : { range: round(range) }), pace: round(1 / pace) }
  }

  // ───────── Coverage and total ─────────
  const len = (i: number) => units[i].to - units[i].from
  const cover = use.reduce((s, i) => s + len(i), 0) / units.reduce((s, _, i) => s + len(i), 0)
  const keep = cover > 0.97 ? 1 : cover ** 1.3
  // With neither the text nor the audio of the original there is nothing to hold the sounds against.
  const heard = segments.length > 0 || input.referenceSamples !== undefined
  if (!heard) sound = 0.69 * melody + 0.31 * rhythm
  // Too little pitch in a kana or two to compare a melody: the other two parts decide, with a limit when the original did have one.
  if (!tune && M <= 3) melody = Math.min(P0 < 6 ? 100 : 70, 0.55 * rhythm + 0.45 * sound)
  // A word can't have a good melody when a third of it was never compared.
  if (tune && M <= 6 && voices.reduce((n, v, i) => n + (v >= 5 && Number.isNaN(delta[i]) ? v : 0), 0) >= P0 / 3) melody = Math.min(melody, 55)
  // In a word every sound counts, so other kana show earlier than in a line. Noise lowers how alike everything sounds and gets an allowance.
  // One kana is too little to go by, and in an original that is itself hard to make out, not much can be asked for.
  const alone = textFit !== undefined && M > 1, clear = clamp((level - quantile(T.db, 0.05) - 14) / 16, 0, 1), limit = alone ? 52 + 20 * clear * Math.min(1, (M - 1) / 2) : 52
  const misfit = alone ? clamp(1 + (textFit! - Math.min(0.2, aligned!.fit - 1)) * 0.3, 0.55, 1) : 1
  const wrongWords = heard && (sound < 52 || misfit < 0.8)
  const doubt = heard && sound < limit ? 0.5 + (0.5 * sound) / limit : 1
  melody = clamp(melody * keep, 0, 100); rhythm = clamp(rhythm * keep, 0, 100); sound = clamp(sound * keep, 0, 100)
  let total = 0.55 * melody + 0.25 * rhythm + 0.2 * sound
  const voice = input.emulate && tune && !song ? voiceMatch() : undefined
  // It can only cost points: a voice of the right height doesn't make up for the wrong melody or other words.
  if (voice) total *= 1 - 0.4 * (1 - voice.score / 100)
  total *= doubt * misfit
  // The melody is what is practised here: saying the right words in time can't make up for a flat or upside-down one.
  if (tune && !song) total = Math.min(total, 26 + 0.8 * melody)
  if (clipShare > 0.04) total -= 3
  total = Math.round(clamp(total, 0, 100))

  // ───────── Per mora ─────────
  /** Height of the voice in a kana where the original has none, on the original's scale */
  const ownHeight = (i: number): number | undefined => {
    const v: number[] = [], [a, b] = place.get(i) ?? [0, 0]
    for (let j = a; j < b; j++) { const y = takeAt(j * STEP); if (!Number.isNaN(y)) v.push(y) }
    return tune && !song && v.length >= 4 ? round((median(v) - offset) / gain) : undefined
  }
  const br = line ? breaks(line) : []
  const at = (i: number) => { const p = place.get(i); return p ? { takeStart: round(p[0] * STEP), takeEnd: round(p[1] * STEP) } : {} }
  const morae: MoraResult[] = !segments.length ? Array.from({ length: moraCount }, (_, index) => ({ index, verdict: 'unscored' as const })) : units.map((u, i) => {
    const late = Number.isNaN(lag[i]) ? undefined : round(lag[i])
    if (!present[i]) return { index: i, score: 0, verdict: 'missed' as const }
    const g = segments.find((s) => s.mora === i && !s.onset)
    const time = fall(Math.max(Math.abs(lag[i]) * 0.6, Math.abs(stretch[i])), 0.17 * tol)
    if (Number.isNaN(delta[i]) || (g?.mayDevoice && P.filter((p) => p.u === i).length < 5)) {
      // No height to compare, as in a whispered こ. The sound itself was heard, so that is what counts; for っ its length.
      const noPitch = voices[i] < 5 ? 'original' as const : 'yours' as const, like = g?.cls === cls('cl') ? time : clamp(((alike[i] - 0.25) / 0.45) * 100, 0, 100)
      const own = noPitch === 'original' ? ownHeight(i) : undefined
      return { index: i, ...(like >= 45 ? { score: Math.round(0.8 * like + 0.2 * time) } : {}), ...(own === undefined ? {} : { ownSt: own }), noPitch, deltaSec: late, ...at(i), verdict: like >= 75 && noPitch === 'original' ? 'great' as const : like >= 45 ? 'ok' as const : 'unscored' as const }
    }
    const d = delta[i], pitch = fall(Math.abs(d), 3 * tol)
    const a = Math.abs(d) / tol
    const verdict = a > 2.4 ? (d > 0 ? 'high' : 'low') : Math.abs(lag[i]) > 0.13 * tol ? (lag[i] > 0 ? 'late' : 'early') : a < 1.3 && Math.abs(stretch[i]) < 0.09 * tol ? 'great' : 'ok'
    return { index: i, score: Math.round(0.8 * pitch + 0.2 * time), deltaSt: Math.round(d * 100) / 100, deltaSec: late, ...at(i), verdict }
  })

  // ───────── Curves ─────────
  const centre = voice ? refCentre + voice.shift : song ? refCentre + octave : tune ? offset : takeCentre
  const yours = curve(takeSt, takeTrack, centre, (t) => t * rate - shift, -0.5, (end - start) * 1.6 + 1)
  const nearestRef = (f: number) => { const v = refAt(start + f * STEP); return Number.isNaN(v) ? refCentre : v }
  const yoursAligned: CurvePoint[] = []
  for (let f = rExt[0]; f < rExt[1]; f += 2) { const at = W.at[f], y = Number.isNaN(at ?? NaN) ? NaN : takeAt(at * STEP); yoursAligned.push({ t: round(f * STEP), st: Number.isNaN(y) ? null : round(song ? y - centre - 12 * Math.round((y - centre - (nearestRef(f) - refCentre)) / 12) : y - centre) }) }

  const evidence: Evidence = {
    line, units: units.map((u, i) => ({ present: present[i], delta: delta[i], ref: refLevel[i], mine: myLevel[i], lag: lag[i], stretch: stretch[i], length: r1[i] - r0[i], pauseBefore: u.pauseBefore })),
    breaks: br, pace, cover, rawGain, bend, spread, ownSpread, err, wrongWords, extraPause, tol, late, clipShare, key: song ? key : 0, parts: { melody, rhythm, sound }, song,
    named: segments.length > 0, voice,
  }
  const result: TakeResult = { total, grade: gradeOf(total), parts: { melody: Math.round(melody), rhythm: Math.round(rhythm), sound: Math.round(sound) }, original, yours, yoursAligned, morae, ...(voice ? { voice: { ...voice, targetHz: round(stToHz(refCentre + voice.shift)) } } : {}), notes: feedback(evidence) }
  return result
}
