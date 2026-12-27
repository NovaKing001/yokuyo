import type { PitchTrack } from '@shared/types'
import { hzToSt, median, quantile, stToHz } from './dsp'
import { detect, type RunModel } from './swiftf0'
import { cleanPitch, FMIN, sliceTrack } from './track'

/** Does something keep sounding behind the voice? Speech alone leaves gaps far below its own level. */
export const hasBackground = (t: PitchTrack) => t.energyDb.length > 20 && quantile(t.energyDb, 0.95) - quantile(t.energyDb, 0.06) < 26

/**
 * Over music the pitch model follows whichever is louder at the moment. Asking again within the
 * speaker's own range recovers most of the frames where the music won.
 */
export async function refineReference(run: RunModel, ref: PitchTrack, start: number, end: number, samples: Float32Array): Promise<PitchTrack> {
  const line = sliceTrack(ref, start, end)
  if (!hasBackground(line)) return ref
  // Louder frames are more likely to be the voice, so the centre comes from them.
  const loud = quantile(line.energyDb, 0.6), st: number[] = []
  for (let i = 0; i < line.hz.length; i++) if (line.hz[i] > 0 && line.energyDb[i] > loud && line.confidence[i] > 0.7) st.push(hzToSt(line.hz[i]))
  if (st.length < 12) return ref
  const centre = median(st), fmin = Math.max(FMIN, stToHz(centre - 9)), fmax = stToHz(centre + 9)
  const again = await detect(run, samples, fmin, fmax)
  const out: PitchTrack = { ...ref, hz: ref.hz.slice() }
  const raw = { hz: new Float32Array(again.hz.length), confidence: new Float32Array(again.hz.length), energyDb: again.energyDb }
  const at = (i: number) => Math.round((start + i * ref.hopSec - ref.startSec) / ref.hopSec)
  for (let i = 0; i < again.hz.length; i++) { raw.hz[i] = again.hz[i]; raw.confidence[i] = ref.confidence[at(i)] ?? 0 }
  const hz = cleanPitch(raw)
  // Short stretches that jump well away from the voice on both sides are still the music.
  for (let i = 0; i < hz.length;) {
    if (!(hz[i] > 0)) { i++; continue }
    let j = i + 1
    while (j < hz.length && hz[j] > 0 && Math.abs(hzToSt(hz[j]) - hzToSt(hz[j - 1])) < 3) j++
    const l = i > 0 && hz[i - 1] > 0 ? hzToSt(hz[i]) - hzToSt(hz[i - 1]) : 0, r = j < hz.length && hz[j] > 0 ? hzToSt(hz[j - 1]) - hzToSt(hz[j]) : 0
    if (j - i < 9 && (l || r) && (!l || !r || Math.sign(l) === Math.sign(r))) hz.fill(0, i, j)
    i = j
  }
  for (let i = 0; i < hz.length; i++) { const k = at(i); if (k >= 0 && k < out.hz.length) out.hz[k] = hz[i] }
  return out
}
