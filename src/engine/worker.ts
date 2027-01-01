/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { alignMorae } from './core/align'
import { hearReadings } from './core/hear'
import { judgeOnset, onsetFeatures } from './core/onset'
import { phoneMap } from './core/phones'
import { measureInLine, measureMelody } from './core/accent'
import { measurePair } from './core/pairs'
import { shiftPitch, wantedPitch } from './core/correct'
import { resample, SR } from './core/dsp'
import { refineReference } from './core/refine'
import { score } from './core/score'
import { spokenTimes } from './core/spoken'
import { detect, detectFrames, type RunModel } from './core/swiftf0'
import { FMAX_SONG, FMAX_SPEECH, FMIN, makeTrack } from './core/track'
import { WavReader } from './core/wav'
import type { PitchTrack } from '@shared/types'
import type { JobName, Jobs, Reply, Request } from './protocol'
import { analyze, analyzeLine } from './text/analyze'
import { WordIndex } from './text/lookup'
import { wordIn } from './text/clean'
import { opensIn } from './text/opens'
import { scanLine } from './text/scan'
import { gunzip, loadTextTools, type TextTools } from './text/dict'

const scope = self as unknown as DedicatedWorkerGlobalScope
let base = ''
const file = async (path: string): Promise<ArrayBuffer> => {
  const r = await fetch(new URL(path, base))
  if (!r.ok) throw new Error(`Part of the app is missing (${path}, ${r.status}). Reinstalling Yokuyo should fix it.`)
  return r.arrayBuffer()
}
/** Loads once; a failure is forgotten so that the next call tries again. */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined
  return () => (p ??= make().catch((e) => { p = undefined; throw e }))
}
const session = once(async () => {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.logLevel = 'error'
  const [wasm, model] = await Promise.all([fetch(new URL(wasmUrl, scope.location.href)).then((r) => { if (!r.ok) throw new Error(`The pitch engine could not be loaded (${r.status}).`); return r.arrayBuffer() }), file('models/swift-f0.onnx')])
  ort.env.wasm.wasmBinary = wasm
  const s = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  await infer(s, new Float32Array(4096), FMIN, FMAX_SONG)
  return s
})
async function infer(s: ort.InferenceSession, audio: Float32Array, fmin: number, fmax: number) {
  const scalar = (v: number) => new ort.Tensor('float32', Float32Array.of(v), [])
  const r = await s.run({ audio: new ort.Tensor('float32', audio, [1, audio.length]), fmin: scalar(fmin), fmax: scalar(fmax) })
  return { pitch: r.pitch.data as Float32Array, confidence: r.confidence.data as Float32Array }
}
const run: RunModel = async (audio, fmin, fmax) => infer(await session(), audio, fmin, fmax)
const text: () => Promise<TextTools> = once(() => loadTextTools((n) => file(`dict/${n}`)))
/** Built when somebody first looks a word up. */
const words = once(async () => {
  const [accents, meanings] = await Promise.all(['accents', 'meanings'].map(async (n) => new TextDecoder().decode(await gunzip(await file(`dict/${n}.txt.gz`)))))
  return new WordIndex(accents, meanings)
})

let refined: { key: string; track: PitchTrack } | undefined
let reader: { url: string; wav: WavReader } | undefined
const jobs: { [K in JobName]: (a: Jobs[K]['args']) => Promise<Jobs[K]['result']> } = {
  async init(a) { base = a.base; await Promise.all([a.pitch ? session() : undefined, a.text ? text() : undefined]) },
  async chunk(a) {
    if (reader?.url !== a.url) reader = { url: a.url, wav: new WavReader(a.url) }
    const { wav } = reader
    return detectFrames(run, (from, to) => wav.read(from, Math.min(to, (a.total + 1) * 256)), a.start, a.end, a.total, a.fmin, a.fmax)
  },
  async samples({ samples, sampleRate }) { return makeTrack(await detect(run, resample(samples, sampleRate, SR), FMIN, FMAX_SONG)) },
  async text(a) { return analyzeLine(a.text, await text(), a.readings) },
  async readings(a) {
    const { line, options, starts } = analyze(a.text, await text(), { chosen: a.readings, options: true })
    const i = line.tokens.findIndex((t, k) => a.at >= starts[k] && a.at < starts[k] + t.surface.length)
    return i < 0 ? [] : [...options[i]].sort((x, y) => x.cost - y.cost).map((o) => o.kana).sort((x, y) => Number(y === line.tokens[i].reading) - Number(x === line.tokens[i].reading))
  },
  async hear(a) { return hearReadings(a.text, a.samples, await text(), a) },
  /** An inflected word is found under its dictionary form. */
  async search(a) {
    const index = await words(), found = index.search(a)
    if (found.length || !a.text.trim()) return found
    const token = analyzeLine(a.text.trim(), await text()).tokens.find((t) => t.dictionaryForm && t.moraCount)
    return token ? index.search({ ...a, text: token.dictionaryForm! }) : found
  },
  async scan(a) {
    const [index, tools] = await Promise.all([words(), text()])
    return scanLine(analyzeLine(a.text, tools, a.readings), a.at, index)
  },
  async opens(a) { const index = await words(); return a.lines.map((l) => opensIn(l, index)) },
  async have(a) { const index = await words(); return a.words.map((w) => !!index.entry(w)) },
  async clean(a) { const [index, tools] = await Promise.all([words(), text()]); return a.words.map((w) => wordIn(w, tools, index) ?? null) },
  async kana(a) { return (await words()).kanaOf(a.words) },
  async entry(a) { return (await words()).entry(a) },
  async pair({ take, short, long, kind }) {
    const x = resample(take.samples, take.sampleRate, SR), track = makeTrack(await detect(run, x, FMIN, FMAX_SPEECH), 0, FMAX_SPEECH)
    return track.hz.filter((v) => v > 0).length < 5 ? null : measurePair(x, track, short, long, kind)
  },
  async melody({ take, kana, inside }) {
    const x = resample(take.samples, take.sampleRate, SR), track = makeTrack(await detect(run, x, FMIN, FMAX_SPEECH), 0, FMAX_SPEECH)
    return inside ? measureInLine(x, track, inside.line, inside.from, kana.length) : measureMelody(x, track, kana)
  },
  async onset({ take, kana, at, target }) {
    const x = resample(take.samples, take.sampleRate, SR), track = makeTrack(await detect(run, x, FMIN, FMAX_SPEECH), 0, FMAX_SPEECH)
    const f = track.hz.filter((v) => v > 0).length < 5 ? null : onsetFeatures(phoneMap(track, 0, x.length / SR, x), kana, at)
    return f && judgeOnset(f, target)
  },
  async correct({ take, melody, rate }) {
    const track = makeTrack(await detect(run, resample(take.samples, take.sampleRate, SR), FMIN, FMAX_SPEECH), 0, FMAX_SPEECH)
    const wanted = wantedPitch(track, melody, rate)
    if (!wanted) return null
    const samples = shiftPitch(take.samples, take.sampleRate, track, wanted)
    return { ...take, samples, peak: samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0) }
  },
  async align(a) { return alignMorae(a.line, a.track, a.start, a.end, a.words, a.samples) },
  async spoken(a) { return spokenTimes(a) },
  async score(input) {
    const take16 = resample(input.take.samples, input.take.sampleRate, SR), fmax = input.settings.songMode ? FMAX_SONG : FMAX_SPEECH
    const takeTrack = makeTrack(await detect(run, take16, FMIN, fmax), 0, fmax)
    let reference = input.reference
    if (input.referenceSamples && !input.settings.songMode) {
      const key = `${input.start}|${input.end}|${reference.startSec}|${reference.hz.reduce((a, b) => a * 0.999 + b, 0)}`
      if (refined?.key !== key) refined = { key, track: await refineReference(run, reference, input.start, input.end, input.referenceSamples) }
      reference = refined.track
    }
    return score({ input: { ...input, reference }, take16, takeTrack })
  },
}
scope.onmessage = async (e: MessageEvent<Request>) => {
  const { id, job, args } = e.data
  let reply: Reply
  try { reply = { id, ok: true, result: await (jobs[job] as (a: unknown) => Promise<unknown>)(args) } } catch (err) { reply = { id, ok: false, message: err instanceof Error ? err.message : String(err) } }
  scope.postMessage(reply)
}
