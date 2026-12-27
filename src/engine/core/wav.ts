import type { Recording } from '@shared/types'

/** 16-bit mono PCM WAV with a canonical 44-byte header. */
export function encodeWav(rec: Pick<Recording, 'samples' | 'sampleRate'>): ArrayBuffer {
  const { samples } = rec, rate = Math.round(rec.sampleRate), n = samples.length
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const tag = (o: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  tag(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  tag(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, Math.round(s * 32767), true) }
  return buf
}
export function pcm16ToFloat(bytes: Uint8Array): Float32Array {
  const n = bytes.byteLength >> 1, out = new Float32Array(n)
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < n; i++) out[i] = v.getInt16(i * 2, true) / 32768
  return out
}

/** Random access to the samples of an analysis WAV over HTTP Range, or in memory if the server ignores Range. */
export class WavReader {
  private whole?: Promise<Uint8Array>
  /** false once the server has answered a Range request with the whole file */
  get ranged() { return !this.whole }
  constructor(private readonly url: string, private readonly signal?: AbortSignal) {}
  /** number of samples in the file, from Content-Range; undefined if the server won't say */
  async length(): Promise<number | undefined> {
    const r = await fetch(this.url, { headers: { Range: 'bytes=0-43' }, signal: this.signal })
    if (!r.ok) throw new Error(`The audio for this item could not be read (${r.status}).`)
    if (r.status === 206) {
      await r.arrayBuffer()
      const total = Number(/\/(\d+)\s*$/.exec(r.headers.get('Content-Range') ?? '')?.[1])
      return total > 0 ? Math.max(0, (total - 44) >> 1) : undefined
    }
    this.whole ??= r.arrayBuffer().then((b) => new Uint8Array(b))
    return ((await this.whole).length - 44) >> 1
  }
  /** samples [from, to); shorter at the end of the file */
  async read(from: number, to: number): Promise<Float32Array> {
    from = Math.max(0, Math.floor(from)); to = Math.max(from, Math.floor(to))
    if (to === from) return new Float32Array(0)
    if (!this.whole) {
      const r = await fetch(this.url, { headers: { Range: `bytes=${44 + from * 2}-${44 + to * 2 - 1}` }, signal: this.signal })
      if (r.status === 416) { await r.body?.cancel(); return new Float32Array(0) }
      if (!r.ok) throw new Error(`The audio for this item could not be read (${r.status}).`)
      if (r.status === 206) return pcm16ToFloat(new Uint8Array(await r.arrayBuffer()))
      this.whole ??= r.arrayBuffer().then((b) => new Uint8Array(b))
    }
    const all = await this.whole
    return pcm16ToFloat(all.subarray(Math.min(all.length, 44 + from * 2), Math.min(all.length, 44 + to * 2)))
  }
}
