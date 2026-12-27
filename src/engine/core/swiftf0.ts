/**
 * Port of the windowing in swift-f0 0.3 (MIT, Lars Nieradzik). The network itself is
 * public/models/swift-f0.onnx; `run` hides which ONNX runtime executes it.
 */
export const HOP = 256
export const HOP_SEC = HOP / 16000
export const MODEL_FMIN = 46.875
export const MODEL_FMAX = 2093.75
export const LOOKAHEAD_FRAMES = 10
export const LEFT_FRAMES = 11
export const WINDOW_FRAMES = 1875
const SILENCE_PEAK = 1e-3

export type RunModel = (audio: Float32Array, fmin: number, fmax: number) => Promise<{ pitch: Float32Array; confidence: Float32Array }>
export interface RawPitch { hz: Float32Array; confidence: Float32Array; energyDb: Float32Array }

async function runWindow(run: RunModel, audio: Float32Array, fmin: number, fmax: number): Promise<RawPitch> {
  const { pitch, confidence: c } = await run(audio, fmin, fmax)
  const n = c.length, confidence = Float32Array.from(c), energyDb = new Float32Array(n)
  let prev = 0
  for (let i = 0; i < n; i++) {
    let peak = 0, power = 0
    for (let j = i * HOP, e = Math.min(audio.length, j + HOP); j < e; j++) { const v = audio[j]; const a = Math.abs(v); if (a > peak) peak = a; power += v * v }
    if (peak < SILENCE_PEAK) confidence[i] = 0
    energyDb[i] = Math.max(-90, 20 * Math.log10(Math.max(Math.sqrt((prev + power) / 512), 1e-7)))
    prev = power
  }
  return { hz: Float32Array.from(pitch), confidence, energyDb }
}

/** Frames [start, end) of a signal of `total` frames. `read` returns 16 kHz samples [from, to). */
export async function detectFrames(run: RunModel, read: (from: number, to: number) => Float32Array | Promise<Float32Array>, start: number, end: number, total: number, fmin: number, fmax: number): Promise<RawPitch> {
  const left = Math.max(0, start - LEFT_FRAMES)
  const audio = await read(left * HOP, end < total ? (end + LOOKAHEAD_FRAMES) * HOP : Number.MAX_SAFE_INTEGER)
  if (!audio.length) return { hz: new Float32Array(0), confidence: new Float32Array(0), energyDb: new Float32Array(0) }
  const r = await runWindow(run, audio, fmin, fmax)
  const cut = (a: Float32Array) => a.slice(start - left, end - left)
  return { hz: cut(r.hz), confidence: cut(r.confidence), energyDb: cut(r.energyDb) }
}

export async function detect(run: RunModel, signal: Float32Array, fmin = MODEL_FMIN, fmax = MODEL_FMAX): Promise<RawPitch> {
  if (!signal.length) return { hz: new Float32Array(0), confidence: new Float32Array(0), energyDb: new Float32Array(0) }
  const n = Math.max(1, Math.floor(signal.length / HOP))
  const out: RawPitch = { hz: new Float32Array(n), confidence: new Float32Array(n), energyDb: new Float32Array(n) }
  for (let s = 0; s < n; s += WINDOW_FRAMES) {
    const e = Math.min(s + WINDOW_FRAMES, n)
    const p = await detectFrames(run, (a, b) => signal.subarray(a, Math.min(b, signal.length)), s, e, n, fmin, fmax)
    out.hz.set(p.hz.subarray(0, e - s), s); out.confidence.set(p.confidence.subarray(0, e - s), s); out.energyDb.set(p.energyDb.subarray(0, e - s), s)
  }
  return out
}
