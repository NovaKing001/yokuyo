/** Small, dependency-free signal helpers. Pure functions, safe in Node, workers and the page. */
export const SR = 16000

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
export const mean = (a: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]
  return a.length ? s / a.length : 0
}
export function quantile(values: ArrayLike<number>, q: number): number {
  if (!values.length) return 0
  const s = Float64Array.from(values).sort()
  const p = (s.length - 1) * q
  const i = Math.floor(p)
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (p - i)
}
export const median = (a: ArrayLike<number>) => quantile(a, 0.5)
export const hzToSt = (hz: number) => 12 * Math.log2(hz / 440)
export const stToHz = (st: number) => 440 * 2 ** (st / 12)

// ───────────── Resampling ─────────────
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
function besselI0(x: number) {
  let s = 1, t = 1
  for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-12 * s) break }
  return s
}

/** Streaming windowed-sinc (Kaiser) sample-rate converter for any pair of rates. */
export class Resampler {
  private readonly phases: number
  private readonly step: number
  private readonly half: number
  private readonly table: Float32Array
  private readonly width: number
  private buf = new Float32Array(0)
  /** index of buf[0] in the input stream, may be negative (leading zeros) */
  private base: number
  private pos = 0
  readonly same: boolean
  constructor(readonly from: number, readonly to: number, zeros = 16) {
    from = Math.round(from); to = Math.round(to)
    const g = gcd(from, to)
    // Rates such as 44 099 Hz would need thousands of phases: snap to a fine grid instead.
    this.phases = Math.min(to / g, 1920)
    this.step = from / to
    this.same = from === to
    const cutoff = Math.min(1, to / from) * 0.92
    this.half = Math.ceil(zeros / cutoff)
    this.width = this.half * 2
    this.table = new Float32Array(this.phases * this.width)
    const beta = 8, norm = besselI0(beta)
    for (let p = 0; p < this.phases; p++) {
      let sum = 0
      for (let k = 0; k < this.width; k++) {
        const x = k - this.half + 1 - p / this.phases
        const w = Math.abs(x) >= this.half ? 0 : besselI0(beta * Math.sqrt(1 - (x / this.half) ** 2)) / norm
        const s = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x)
        sum += this.table[p * this.width + k] = s * w
      }
      for (let k = 0; k < this.width; k++) this.table[p * this.width + k] /= sum
    }
    this.base = -this.half
    this.buf = new Float32Array(this.half)
  }
  push(x: Float32Array, last = false): Float32Array {
    if (this.same) return x.slice()
    const tail = last ? this.half + 1 : 0
    const b = new Float32Array(this.buf.length + x.length + tail)
    b.set(this.buf); b.set(x, this.buf.length)
    const end = this.base + b.length
    const count = Math.max(0, Math.ceil((end - this.half - this.pos * this.step) / this.step))
    const out = new Float32Array(count)
    const { phases, width, half, table, step } = this
    for (let n = 0; n < count; n++) {
      const t = (this.pos + n) * step
      let i = Math.floor(t + 1e-9)
      let p = Math.round((t - i) * phases)
      if (p >= phases) { p = 0; i++ }
      let s = 0
      const o = i - half + 1 - this.base
      const q = p * width
      for (let k = 0; k < width; k++) { const v = b[o + k]; if (v !== undefined) s += v * table[q + k] }
      out[n] = s
    }
    this.pos += count
    const keep = clamp(Math.floor(this.pos * step) - half - this.base, 0, b.length)
    this.buf = b.slice(keep)
    this.base += keep
    return out
  }
}
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (Math.round(from) === Math.round(to)) return x
  const out = new Resampler(from, to).push(x, true)
  const n = Math.max(1, Math.round((x.length * to) / from))
  return out.length >= n ? out.subarray(0, n) : out
}

// ───────────── FFT ─────────────
export class FFT {
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly rev: Uint32Array
  constructor(readonly n: number) {
    const bits = Math.log2(n)
    this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2)
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / n); this.sin[i] = Math.sin((2 * Math.PI * i) / n) }
    this.rev = new Uint32Array(n)
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); this.rev[i] = r }
  }
  transform(re: Float64Array, im: Float64Array) {
    const { n, rev, cos, sin } = this
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
    for (let size = 2; size <= n; size *= 2) {
      const h = size / 2, step = n / size
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
        const a = i + j, b = a + h
        const tr = re[b] * cos[k] + im[b] * sin[k], ti = im[b] * cos[k] - re[b] * sin[k]
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
  }
}

// ───────────── Spectral features ─────────────
export const FEAT_HOP = 128
const NFFT = 512, WIN = 400, NMEL = 26
export const NCEP = 12
const mel = (f: number) => 1127 * Math.log(1 + f / 700)
const unmel = (m: number) => 700 * (Math.exp(m / 1127) - 1)
let kit: { fft: FFT; win: Float64Array; bank: { from: number; w: Float64Array }[]; dct: Float64Array } | undefined
function tools() {
  if (kit) return kit
  const win = Float64Array.from({ length: WIN }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WIN - 1)))
  const lo = mel(80), hi = mel(7600)
  const edge = Array.from({ length: NMEL + 2 }, (_, i) => (unmel(lo + ((hi - lo) * i) / (NMEL + 1)) * NFFT) / SR)
  const bank = Array.from({ length: NMEL }, (_, b) => {
    const [l, c, r] = [edge[b], edge[b + 1], edge[b + 2]]
    const from = Math.ceil(l), to = Math.floor(r)
    return { from, w: Float64Array.from({ length: Math.max(1, to - from + 1) }, (_, i) => Math.max(0, Math.min((from + i - l) / (c - l), (r - from - i) / (r - c)))) }
  })
  const dct = new Float64Array(NCEP * NMEL)
  for (let k = 0; k < NCEP; k++) for (let m = 0; m < NMEL; m++) dct[k * NMEL + m] = Math.sqrt(2 / NMEL) * Math.cos((Math.PI * (k + 1) * (m + 0.5)) / NMEL)
  return (kit = { fft: new FFT(NFFT), win, bank, dct })
}
export interface Features {
  frames: number
  hopSec: number
  /** frames × NCEP, c1..c12, not normalised */
  cep: Float32Array
  /** level of the 25 ms window, dBFS */
  db: Float32Array
}
/** MFCC c1..c12 and level every 8 ms; frame i is centred on sample i * FEAT_HOP. */
export function features(x: Float32Array): Features {
  const { fft, win, bank, dct } = tools()
  const frames = Math.max(1, Math.floor(x.length / FEAT_HOP))
  const cep = new Float32Array(frames * NCEP), db = new Float32Array(frames)
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), le = new Float64Array(NMEL)
  // Two real frames share one complex FFT.
  const put = (f: number, dst: Float64Array) => {
    dst.fill(0)
    const o = f * FEAT_HOP - WIN / 2
    let e = 0
    for (let i = 0; i < WIN; i++) {
      const v = x[o + i] ?? 0
      e += v * v
      dst[i] = (v - 0.97 * (x[o + i - 1] ?? 0)) * win[i]
    }
    db[f] = Math.max(-90, 10 * Math.log10(e / WIN + 1e-12))
  }
  const finish = (f: number, pw: (k: number) => number) => {
    for (let b = 0; b < NMEL; b++) { let s = 0; const { from, w } = bank[b]; for (let i = 0; i < w.length; i++) s += w[i] * pw(from + i); le[b] = Math.log(s + 1e-7) }
    for (let k = 0; k < NCEP; k++) { let s = 0; for (let m = 0; m < NMEL; m++) s += dct[k * NMEL + m] * le[m]; cep[f * NCEP + k] = s }
  }
  for (let f = 0; f < frames; f += 2) {
    put(f, re)
    if (f + 1 < frames) put(f + 1, im); else im.fill(0)
    fft.transform(re, im)
    finish(f, (k) => { const j = (NFFT - k) % NFFT; return ((re[k] + re[j]) ** 2 + (im[k] - im[j]) ** 2) / 4 })
    if (f + 1 < frames) finish(f + 1, (k) => { const j = (NFFT - k) % NFFT; return ((im[k] + im[j]) ** 2 + (re[j] - re[k]) ** 2) / 4 })
  }
  return { frames, hopSec: FEAT_HOP / SR, cep, db }
}
