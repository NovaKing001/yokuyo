import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { pcm16ToFloat } from '../../src/engine/core/wav'
import type { ScoreInput, TakeResult } from '../../src/shared/types'
import { SR } from '../../src/engine/core/dsp'
import { refineReference } from '../../src/engine/core/refine'
import { score } from '../../src/engine/core/score'
import { detect, type RunModel } from '../../src/engine/core/swiftf0'
import { FMAX_SONG, FMAX_SPEECH, FMIN, makeTrack } from '../../src/engine/core/track'
import { analyzeLine } from '../../src/engine/text/analyze'
import { loadTextTools, type TextTools } from '../../src/engine/text/dict'

export const root = resolve(import.meta.dirname, '../..')
export const readBuf = (p: string): ArrayBuffer => { const b = readFileSync(resolve(root, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
export function wav(p: string) {
  const b = readBuf(p), v = new DataView(b)
  return { samples: pcm16ToFloat(new Uint8Array(b, 44)), sampleRate: v.getUint32(24, true) }
}
let session: Promise<ort.InferenceSession> | undefined
export const runModel: RunModel = async (audio, fmin, fmax) => {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = readBuf('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
  session ??= ort.InferenceSession.create(new Uint8Array(readBuf('public/models/swift-f0.onnx')))
  const r = await (await session).run({ audio: new ort.Tensor('float32', audio, [1, audio.length]), fmin: new ort.Tensor('float32', [fmin], []), fmax: new ort.Tensor('float32', [fmax], []) })
  return { pitch: r.pitch.data as Float32Array, confidence: r.confidence.data as Float32Array }
}

export const textTools = (() => { let p: Promise<TextTools> | undefined; return () => (p ??= loadTextTools(async (n) => readBuf(`public/dict/${n}`))) })()
export const AME = '雨が降っているから、傘を持っていきます。'
export const KYO = '今日はとても暑いので、水をたくさん飲みました。'
export async function trackOf(samples: Float32Array, fmax = FMAX_SONG) { return makeTrack(await detect(runModel, samples, FMIN, fmax), 0, fmax) }
/** The whole path the worker takes, in Node. Files are names in tests/fixtures. */
export async function grade(reference: string, take: string | Float32Array, opts: { text?: string | null; strictness?: number; songMode?: boolean; takeOffset?: number; rate?: number; latencyMs?: number; samples?: boolean } = {}): Promise<TakeResult> {
  const ref = wav(`tests/fixtures/${reference}.wav`).samples, x = typeof take === 'string' ? wav(`tests/fixtures/${take}.wav`).samples : take
  const text = opts.text === undefined ? (reference.startsWith('ame') ? AME : KYO) : opts.text, end = ref.length / SR, songMode = opts.songMode ?? false
  let track = await trackOf(ref)
  const referenceSamples = opts.samples === false ? undefined : ref
  if (referenceSamples && !songMode) track = await refineReference(runModel, track, 0, end, ref)
  const input: ScoreInput = {
    reference: track, start: 0, end, referenceSamples, takeOffset: opts.takeOffset, rate: opts.rate,
    take: { samples: x, sampleRate: SR, durationSec: x.length / SR, peak: x.reduce((a, b) => Math.max(a, Math.abs(b)), 0) },
    line: text ? analyzeLine(text, await textTools()) : undefined, settings: { strictness: opts.strictness ?? 0.5, songMode, latencyMs: opts.latencyMs ?? 0 },
  }
  return score({ input, take16: x, takeTrack: await trackOf(x, songMode ? FMAX_SONG : FMAX_SPEECH) })
}
