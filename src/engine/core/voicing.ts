import type { PitchTrack } from '@shared/types'
import { SR } from './dsp'

/** How voiced each moment is, from the sound alone: good enough here, and without the pitch model, which takes a lot of memory. */
export function voicing(x: Float32Array): PitchTrack {
  // A quarter of the samples is enough to see whether something repeats 70 to 400 times a second.
  const step = 4, rate = SR / step
  const y = new Float32Array(Math.floor(x.length / step))
  for (let i = 0; i < y.length; i++) { let s = 0; for (let k = 0; k < step; k++) s += x[i * step + k]; y[i] = s / step }
  const hop = 32, win = 128, lo = Math.floor(rate / 400), hi = Math.ceil(rate / 70)
  const n = Math.max(1, Math.ceil(y.length / hop))
  const hz = new Float32Array(n), confidence = new Float32Array(n), energyDb = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    const at = f * hop - (win + hi) / 2 | 0
    const v = (i: number) => y[at + i] ?? 0
    let e0 = 0
    for (let i = 0; i < win; i++) e0 += v(i) ** 2
    energyDb[f] = Math.max(-90, 10 * Math.log10(e0 / win + 1e-12))
    let e = 0, best = 0
    for (let i = 0; i < win; i++) e += v(i + lo) ** 2
    for (let lag = lo; lag <= hi; lag++) {
      let c = 0
      for (let i = 0; i < win; i++) c += v(i) * v(i + lag)
      best = Math.max(best, c / Math.sqrt(e0 * e + 1e-9))
      e += v(win + lag) ** 2 - v(lag) ** 2
    }
    confidence[f] = Math.min(1, Math.max(0, (best - 0.45) / 0.4))
  }
  return { version: 0, hopSec: (hop * step) / SR, startSec: 0, hz, confidence, energyDb }
}
