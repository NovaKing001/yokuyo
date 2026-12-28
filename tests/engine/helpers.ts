import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { pcm16ToFloat } from '../../src/engine/core/wav'
import type { LineText, ScoreInput, TakeResult } from '../../src/shared/types'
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
export async function grade(reference: string, take: string | Float32Array, opts: { text?: string | null; strictness?: number; songMode?: boolean; takeOffset?: number; rate?: number; latencyMs?: number; emulate?: ScoreInput['emulate']; samples?: boolean; /** just these words, or this stretch, of the reference */ line?: LineText; start?: number; end?: number } = {}): Promise<TakeResult> {
  const ref = wav(`tests/fixtures/${reference}.wav`).samples, x = typeof take === 'string' ? wav(`tests/fixtures/${take}.wav`).samples : take
  const text = opts.text === undefined ? (reference.startsWith('ame') ? AME : KYO) : opts.text, start = opts.start ?? 0, end = opts.end ?? ref.length / SR, songMode = opts.songMode ?? false
  let track = await trackOf(ref)
  const referenceSamples = opts.samples === false ? undefined : ref.slice(Math.round(start * SR), Math.round(end * SR))
  if (referenceSamples && !songMode) track = await refineReference(runModel, track, start, end, referenceSamples)
  const input: ScoreInput = {
    reference: track, start, end, referenceSamples, emulate: opts.emulate, takeOffset: opts.takeOffset, rate: opts.rate,
    take: { samples: x, sampleRate: SR, durationSec: x.length / SR, peak: x.reduce((a, b) => Math.max(a, Math.abs(b)), 0) },
    line: opts.line ? opts.line : text ? analyzeLine(text, await textTools()) : undefined, settings: { strictness: opts.strictness ?? 0.5, songMode, latencyMs: opts.latencyMs ?? 0 },
  }
  return score({ input, take16: x, takeTrack: await trackOf(x, songMode ? FMAX_SONG : FMAX_SPEECH) })
}

export const silence = (sec: number) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => 0.0004 * Math.sin(i * i * 0.37))
export const cut = (x: Float32Array, from: number, to = Infinity) => x.slice(Math.round(from * SR), Math.min(x.length, Math.round(to * SR)))
export function join(...parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of parts) { out.set(x, at); at += x.length }
  return out
}
