import type { CurvePoint, LivePitchFrame, MoraTiming } from '@shared/types'

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  return lerp(s[lo], s[Math.min(s.length - 1, lo + 1)], i - lo)
}
export const median = (v: number[]) => percentile(v, 0.5)

/** Index of the first point at or after t (points sorted by t). */
export function lowerBound(points: { t: number }[], t: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].t < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Height of each mora: median pitch while it is spoken, filled in from its neighbours when unvoiced. */
export function moraHeights(points: CurvePoint[], timings: MoraTiming[]): number[] {
  const raw = timings.map(({ start, end }) => {
    const seen: number[] = []
    for (let i = lowerBound(points, start); i < points.length && points[i].t <= end; i++) {
      const st = points[i].st
      if (st !== null) seen.push(st)
    }
    return seen.length ? median(seen) : null
  })
  return raw.map((v, i) => {
    if (v !== null) return v
    let l = i - 1
    let r = i + 1
    while (l >= 0 && raw[l] === null) l--
    while (r < raw.length && raw[r] === null) r++
    const a = l >= 0 ? raw[l] : null
    const b = r < raw.length ? raw[r] : null
    if (a !== null && b !== null) return lerp(a, b, (i - l) / (r - l))
    return a ?? b ?? 0
  })
}

/**
 * Nudges labels sideways just enough that none overlap, moving each as little as possible
 * (isotonic regression on the slack between neighbours). left and right bound the whole row.
 */
export function spreadLabels(centres: number[], widths: number[], gap = 2, left = -Infinity, right = Infinity): number[] {
  const shift: number[] = [0]
  for (let i = 1; i < centres.length; i++) shift[i] = shift[i - 1] + (widths[i - 1] + widths[i]) / 2 + gap
  const blocks: { sum: number; n: number }[] = []
  centres.forEach((c, i) => {
    blocks.push({ sum: c - shift[i], n: 1 })
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]
      const a = blocks[blocks.length - 2]
      if (a.sum / a.n <= b.sum / b.n) break
      a.sum += b.sum
      a.n += b.n
      blocks.pop()
    }
  })
  const n = centres.length
  const min = left + (widths[0] ?? 0) / 2
  const max = Math.max(min, right - (widths[n - 1] ?? 0) / 2 - (shift[n - 1] ?? 0))
  const out: number[] = []
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(clamp(b.sum / b.n, min, max) + shift[out.length])
  return out
}

/**
 * The live tracker is sure of a voice only after a few frames, and then says what the frames before it were.
 * Writes that back and returns those frames, so that short sounds are drawn from their beginning.
 */
export function revive(frames: LivePitchFrame[]): LivePitchFrame[] {
  const before = frames[frames.length - 1]?.before ?? []
  return before.flatMap((hz, i) => {
    const g = frames[frames.length - 1 - before.length + i]
    if (!g || g.hz > 0) return []
    g.hz = hz
    g.confidence = Math.max(g.confidence, 0.5)
    return [g]
  })
}

export interface LineScale { pxPerSec: number; fontPx: number; contentWidth: number; scrolls: boolean }

/** Fits a line to the stage; when the kana would get too small, the line gets wider and scrolls instead. ems: summed width of the kana. */
export function fitLine(width: number, duration: number, ems: number, maxFont: number, padX: number, minFont = 18): LineScale {
  const fit = Math.max(40, width - padX * 2) / Math.max(0.2, duration)
  if (!ems) return { pxPerSec: fit, fontPx: maxFont, contentWidth: width, scrolls: false }
  const perMora = (fit * duration) / ems
  const fontPx = Math.round(clamp(perMora * 0.82, minFont, maxFont))
  const needed = (minFont * 1.18 * ems) / duration
  const pxPerSec = Math.max(fit, needed)
  const contentWidth = Math.max(width, pxPerSec * duration + padX * 2)
  return { pxPerSec, fontPx, contentWidth, scrolls: contentWidth > width + 1 }
}

/** Semitone range to show: the speech itself, never less than an octave, outliers ignored. */
export function stRange(points: CurvePoint[][], minSpan = 12): { lo: number; hi: number } {
  const v = points.flat().flatMap((p) => (p.st === null ? [] : [p.st]))
  if (v.length < 4) return { lo: -minSpan / 2, hi: minSpan / 2 }
  let lo = percentile(v, 0.02)
  let hi = percentile(v, 0.98)
  const grow = minSpan - (hi - lo)
  if (grow > 0) {
    lo -= grow / 2
    hi += grow / 2
  }
  return { lo, hi }
}

/** Joins gaps shorter than maxGap so consonants don't chop the ribbon into crumbs. */
export function voicedRuns(points: CurvePoint[], maxGap = 0.07): { t: number; st: number }[][] {
  const runs: { t: number; st: number }[][] = []
  let run: { t: number; st: number }[] = []
  for (const p of points) {
    if (p.st === null) continue
    if (run.length && p.t - run[run.length - 1].t > maxGap) {
      runs.push(run)
      run = []
    }
    run.push({ t: p.t, st: p.st })
  }
  if (run.length) runs.push(run)
  return runs
}

/** Longest stretch without voice between the first and last voiced point, in seconds. */
export function longestGap(points: CurvePoint[]): number {
  let last: number | null = null
  let gap = 0
  for (const p of points) {
    if (p.st === null) continue
    if (last !== null) gap = Math.max(gap, p.t - last)
    last = p.t
  }
  return gap
}

/**
 * Where the line starts inside the recording. The engine puts the learner's curve on the original's
 * clock without saying by how much it moved it, so the voiced/unvoiced pattern of the live frames is matched back.
 */
export function findTakeOffset(frames: LivePitchFrame[], yours: CurvePoint[], rate: number, takeSec: number): number {
  const live = frames.filter((f) => f.t >= 0)
  const voiced = yours.filter((p) => p.st !== null)
  if (!voiced.length || !live.length) return 0
  const step = 0.01
  const mask = new Uint8Array(Math.ceil((takeSec + 1) / step))
  for (const f of live) {
    if (f.hz <= 0) continue
    const at = Math.round(f.t / step)
    for (let k = -2; k <= 2; k++) if (at + k >= 0 && at + k < mask.length) mask[at + k] = 1
  }
  const stride = Math.max(1, Math.floor(yours.length / 400))
  let best = 0
  let bestScore = -Infinity
  for (let off = -1; off <= takeSec; off += step) {
    let score = 0
    for (let i = 0; i < yours.length; i += stride) {
      const at = Math.round((yours[i].t / rate + off) / step)
      const hit = at >= 0 && at < mask.length && mask[at] === 1
      score += hit === (yours[i].st !== null) ? 1 : -1
    }
    if (score > bestScore) {
      bestScore = score
      best = off
    }
  }
  return best
}
