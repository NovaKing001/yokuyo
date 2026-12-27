import type { Cue, PitchTrack } from '@shared/types'
import { quantile } from './dsp'

/**
 * Cuts speech at its pauses into lines of about 1 to 7 s. Uses level against the local background
 * together with voicing, so that quiet music under the voice does not glue everything together.
 */
export function findPhrases(t: PitchTrack): Cue[] {
  const n = t.hz.length, hop = t.hopSec
  if (!n) return []
  // Local floor and ceiling of the level in blocks of 4 s, looking ±12 s around
  const block = Math.round(4 / hop), nb = Math.ceil(n / block), lo = new Float64Array(nb), hi = new Float64Array(nb)
  for (let b = 0; b < nb; b++) { const e = t.energyDb.subarray(Math.max(0, (b - 3) * block), Math.min(n, (b + 4) * block)); lo[b] = quantile(e, 0.08); hi[b] = quantile(e, 0.92) }
  const all = quantile(t.energyDb, 0.9)
  const s = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const b = Math.floor(i / block), range = hi[b] - lo[b]
    // With a wide range the threshold sits well below speech level; with a loud bed it moves up to the middle.
    const thr = Math.max(hi[b] - Math.max(6, Math.min(26, range * 0.55)), all - 38, -58)
    const loud = 1 / (1 + Math.exp(-(t.energyDb[i] - thr) / 1.8))
    const voice = t.hz[i] > 0 && t.hz[i] < 620 ? 1 : Math.min(0.75, t.confidence[i] + 0.35)
    s[i] = loud * voice
  }
  const w = Math.max(1, Math.round(0.05 / hop)), sm = new Float64Array(n)
  for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { a += s[k]; c++ } sm[i] = a / c }

  type Seg = [number, number]
  let segs: Seg[] = []
  for (let i = 0; i < n;) { if (sm[i] < 0.4) { i++; continue } let j = i; while (j < n && sm[j] >= 0.4) j++; segs.push([i, j]); i = j }
  const sec = (x: number) => x * hop
  const join = (gap: number, max: number) => {
    const out: Seg[] = []
    for (const g of segs) { const p = out[out.length - 1]; if (p && sec(g[0] - p[1]) <= gap && sec(g[1] - p[0]) <= max) p[1] = g[1]; else out.push([...g]) }
    segs = out
  }
  join(0.22, Infinity)
  segs = segs.filter(([a, b]) => { let v = 0; for (let i = a; i < b; i++) if (t.hz[i] > 0) v++; return sec(v) >= 0.18 })
  // Too long: cut at the deepest dip, preferring the middle
  const cut = ([a, b]: Seg): Seg[] => {
    if (sec(b - a) <= 7) return [[a, b]]
    const edge = Math.round(1.2 / hop)
    let at = -1, best = Infinity
    for (let i = a + edge; i < b - edge; i++) {
      let d = 0
      for (let k = -4; k <= 4; k++) d += sm[i + k]
      const off = Math.abs((i - (a + b) / 2) / (b - a)) * 1.2, v = d / 9 + off * 0.5
      if (v < best) { best = v; at = i }
    }
    return at < 0 ? [[a, b]] : [...cut([a, at]), ...cut([at, b])]
  }
  segs = segs.flatMap(cut)
  // Short bits join a close neighbour
  for (let i = 0; i < segs.length; i++) {
    if (sec(segs[i][1] - segs[i][0]) >= 1) continue
    const l = segs[i - 1], r = segs[i + 1], gl = l ? sec(segs[i][0] - l[1]) : Infinity, gr = r ? sec(r[0] - segs[i][1]) : Infinity
    if (l && gl <= gr && gl < 0.6 && sec(segs[i][1] - l[0]) <= 7) { l[1] = segs[i][1]; segs.splice(i--, 1) } else if (r && gr < 0.6 && sec(r[1] - segs[i][0]) <= 7) { r[0] = segs[i][0]; segs.splice(i--, 1) }
  }
  segs = segs.filter(([a, b]) => sec(b - a) >= 0.35)
  return segs.map(([a, b], i) => {
    const before = i ? sec(a - segs[i - 1][1]) : t.startSec + sec(a), after = i < segs.length - 1 ? sec(segs[i + 1][0] - b) : sec(n - b)
    const start = Math.max(0, t.startSec + sec(a) - Math.min(0.15, before / 2)), end = t.startSec + sec(b) + Math.min(0.2, after / 2)
    return { id: `p${i + 1}`, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, text: '' }
  })
}
