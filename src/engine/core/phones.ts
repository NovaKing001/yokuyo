/**
 * A tiny phone classifier (22k weights) trained on synthetic Japanese speech with varied voices,
 * rooms and background music (scripts/train-aligner). It says which broad Japanese sound each 8 ms
 * looks like, whoever is speaking, which makes alignment and comparison across voices possible.
 */
import type { PitchTrack } from '@shared/types'
import { toHira, toRomaji } from '../text/kana'
import { FEAT_HOP, features, NCEP, quantile, SR } from './dsp'
import model from './phone-model.json'

export const CLASSES = model.classes
export const NCLASS = CLASSES.length
export const cls = (name: string) => CLASSES.indexOf(name)
export const STEP = FEAT_HOP / SR
export const LOG_PRIOR = Float64Array.from(model.logPrior)

interface Layer { rows: number; cols: number; w: Float32Array; b: Float32Array }
function unpack(layers: { rows: number; cols: number; scale: number; data: string }[]): Layer[] {
  return layers.map(({ rows, cols, scale, data }) => {
    const bin = atob(data), v = new Float32Array(bin.length / 2)
    for (let i = 0; i < v.length; i++) { const u = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); v[i] = (u > 32767 ? u - 65536 : u) * scale }
    return { rows, cols, w: v.subarray(0, rows * cols), b: v.subarray(rows * cols) }
  })
}
let nets: { full: Layer[]; lite: Layer[] } | undefined

export interface PhoneMap {
  frames: number
  /** time of frame 0; frames are STEP apart */
  startSec: number
  /** frames × NCLASS probabilities */
  p: Float32Array
  db: Float32Array
  voiced: Float32Array
  /** false when made from level and voicing alone */
  full: boolean
}

/**
 * `x`: 16 kHz samples starting at `startSec`, or undefined to work from the track alone.
 * The track supplies voicing and must cover the same stretch.
 */
export function phoneMap(track: PitchTrack, startSec: number, endSec: number, x?: Float32Array): PhoneMap {
  nets ??= { full: unpack(model.full), lite: unpack(model.lite) }
  const f = x && x.length > SR * 0.05 ? features(x) : undefined
  const n = f ? f.frames : Math.max(1, Math.floor((endSec - startSec) / STEP))
  const voiced = new Float32Array(n), db = f ? f.db : new Float32Array(n)
  const at = (a: Float32Array, t: number, empty: number) => {
    const p = (t - track.startSec) / track.hopSec, i = Math.floor(p)
    if (!a.length || i < -1 || i > a.length) return empty
    const l = a[Math.min(a.length - 1, Math.max(0, i))], r = a[Math.min(a.length - 1, Math.max(0, i + 1))]
    return l + (r - l) * (p - i)
  }
  for (let i = 0; i < n; i++) { const t = startSec + i * STEP; voiced[i] = at(track.confidence, t, 0); if (!f) db[i] = at(track.energyDb, t, -90) }
  const top = quantile(db, 0.95), nb = f ? NCEP + 2 : 2
  const base = new Float32Array(n * nb)
  if (f) {
    const m = new Float64Array(NCEP)
    let c = 0
    for (let i = 0; i < n; i++) if (db[i] > top - 30) { c++; for (let k = 0; k < NCEP; k++) m[k] += f.cep[i * NCEP + k] }
    const few = 60 * Math.max(0, 1 - c / 100)
    for (let k = 0; k < NCEP; k++) { m[k] /= c + few || 1; for (let i = 0; i < n; i++) base[i * nb + k] = (f.cep[i * NCEP + k] - m[k]) / model.cepScale[k] }
  }
  for (let i = 0; i < n; i++) { base[i * nb + nb - 2] = Math.min(10, Math.max(-50, db[i] - top)) / 12 + 1.5; base[i * nb + nb - 1] = voiced[i] * 2 - 1 }
  const ctx = model.context, net = f ? nets.full : nets.lite, p = new Float32Array(n * NCLASS)
  let input = new Float32Array(ctx.length * nb)
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ctx.length; c++) { const j = Math.min(n - 1, Math.max(0, i + ctx[c])) * nb; for (let k = 0; k < nb; k++) input[c * nb + k] = base[j + k] }
    let h: Float32Array = input
    for (let l = 0; l < net.length; l++) {
      const { rows, cols, w, b } = net[l], z = b.slice()
      for (let r = 0; r < rows; r++) { const v = h[r]; if (v === 0) continue; const o = r * cols; for (let q = 0; q < cols; q++) z[q] += v * w[o + q] }
      if (l < net.length - 1) for (let q = 0; q < cols; q++) if (z[q] < 0) z[q] = 0
      h = z
    }
    let m = -Infinity, s = 0
    for (let q = 0; q < NCLASS; q++) if (h[q] > m) m = h[q]
    for (let q = 0; q < NCLASS; q++) s += p[i * NCLASS + q] = Math.exp(h[q] - m)
    for (let q = 0; q < NCLASS; q++) p[i * NCLASS + q] /= s
  }
  return { frames: n, startSec, p, db, voiced, full: !!f }
}

// ───────────── Kana to sounds ─────────────
const VOICELESS = new Set(['k', 's', 'sh', 't', 'ch', 'ts', 'h', 'hy', 'f', 'p', 'cl'])
export interface MoraPhones { onset?: string; nucleus: string; /** vowel that is often whispered in this position: す in です */ mayDevoice: boolean }
/** Sounds of each mora. `breakAfter[i]`: a pause may follow mora i. */
export function moraPhones(kana: string[], breakAfter: boolean[] = []): MoraPhones[] {
  const out: MoraPhones[] = []
  let vowel = 'a'
  for (const raw of kana) {
    const k = toHira(raw)
    if (k === 'ん') { out.push({ nucleus: 'N', mayDevoice: false }); vowel = 'N'; continue }
    if (k === 'っ') { out.push({ nucleus: 'cl', mayDevoice: false }); continue }
    if (k === 'ー') { out.push({ nucleus: vowel, mayDevoice: false }); continue }
    const r = toRomaji(k), v = /[aiueo]$/.exec(r)?.[0] ?? 'u'
    let c = r.slice(0, -1)
    if (!c) {
      // おう and えい are long vowels
      const n = v === 'u' && vowel === 'o' ? 'o' : v === 'i' && vowel === 'e' ? 'e' : v
      out.push({ nucleus: n, mayDevoice: false }); vowel = n
      continue
    }
    if (/^[kgnbpmr]y$/.test(c)) c = c[0]
    c = ({ v: 'b', fy: 'f', ty: 't', dy: 'd', kw: 'k', gw: 'g', vy: 'b' } as Record<string, string>)[c] ?? c
    out.push({ onset: c, nucleus: v, mayDevoice: false }); vowel = v
  }
  out.forEach((m, i) => {
    const next = out[i + 1]
    if (m.onset && VOICELESS.has(m.onset) && (m.nucleus === 'i' || m.nucleus === 'u')) m.mayDevoice = !next || breakAfter[i] || VOICELESS.has(next.onset ?? next.nucleus)
  })
  return out
}
/** Typical length of a sound relative to one mora, as log mean and spread. */
export const durationOf = (c: string): [number, number] => (model.duration as unknown as Record<string, [number, number]>)[c] ?? [-0.7, 0.4]
