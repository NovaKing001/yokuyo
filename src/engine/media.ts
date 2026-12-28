import type { AnalyzeOptions, PitchTrack } from '@shared/types'
import { EngineWorker } from './client'
import { HOP, HOP_SEC, type RawPitch } from './core/swiftf0'
import { CLEAN_MARGIN, cleanPitch, FMAX_SONG, FMIN, TRACK_VERSION } from './core/track'
import { WavReader } from './core/wav'

/** 20 s: short enough for quick first results, long enough that the overlap costs little */
const CHUNK = 1250

/** Order of work: the chunk at the playhead, then forwards two for every one backwards. */
export function chunkOrder(count: number, first: number): number[] {
  const out: number[] = []
  let f = Math.max(0, Math.min(count - 1, first)), b = f - 1
  while (out.length < count) { for (let k = 0; k < 2 && f < count; k++) out.push(f++); if (b >= 0) out.push(b--) }
  return out
}

export async function analyzeMedia(url: string, opts: AnalyzeOptions, base: string): Promise<PitchTrack> {
  const { signal, onProgress } = opts
  const stop = () => { throw signal?.reason instanceof Error ? signal.reason : new DOMException('Analysis was cancelled.', 'AbortError') }
  if (signal?.aborted) stop()
  const reader = new WavReader(url, signal), length = await reader.length()
  const total = Math.max(1, Math.floor((length ?? Math.round(opts.durationSec * 16000)) / HOP)), count = Math.ceil(total / CHUNK)
  const raw: RawPitch = { hz: new Float32Array(total), confidence: new Float32Array(total), energyDb: new Float32Array(total).fill(-90) }
  const track: PitchTrack = { version: TRACK_VERSION, hopSec: HOP_SEC, startSec: 0, hz: new Float32Array(total), confidence: raw.confidence, energyDb: raw.energyDb }
  const queue = chunkOrder(count, Math.floor((opts.priorityTime ?? 0) / HOP_SEC / CHUNK))
  // Without Range each helper would hold the whole file, so one has to do.
  const cores = navigator.hardwareConcurrency || 4
  const helpers = Math.max(1, reader.ranged ? Math.min(4, Math.floor(cores / 2), queue.length) : 1)
  const pool: EngineWorker[] = []
  let done = 0, last = 0
  const aborted = new Promise<never>((_, no) => signal?.addEventListener('abort', () => { try { stop() } catch (e) { no(e) } }, { once: true }))
  aborted.catch(() => {})
  try {
    await Promise.race([aborted, Promise.all(Array.from({ length: helpers }, async () => {
      const w = new EngineWorker()
      pool.push(w)
      await w.call('init', { base, text: false, pitch: true })
      for (let c = queue.shift(); c !== undefined && !signal?.aborted; c = queue.shift()) {
        const start = c * CHUNK, end = Math.min(total, start + CHUNK)
        const r = await w.call('chunk', { url, start, end, total, fmin: FMIN, fmax: FMAX_SONG })
        raw.hz.set(r.hz, start); raw.confidence.set(r.confidence, start); raw.energyDb.set(r.energyDb, start)
        // Clean this stretch again with its neighbours, so that chunk edges leave no trace.
        const a = Math.max(0, start - CLEAN_MARGIN), b = Math.min(total, end + CLEAN_MARGIN), a2 = Math.max(0, a - CLEAN_MARGIN), b2 = Math.min(total, b + CLEAN_MARGIN)
        const hz = cleanPitch({ hz: raw.hz.subarray(a2, b2), confidence: raw.confidence.subarray(a2, b2), energyDb: raw.energyDb.subarray(a2, b2) })
        track.hz.set(hz.subarray(a - a2, b - a2), a)
        done++
        const now = performance.now()
        if (onProgress && !signal?.aborted && (now - last > 200 || done === 1 || done === count)) { last = now; onProgress({ fraction: done / count, partial: { ...track } }) }
      }
    }))])
  } finally { for (const w of pool) w.close() }
  if (signal?.aborted) stop()
  return track
}
