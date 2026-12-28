import type { EngineApi } from '@shared/types'
import { EngineWorker } from './client'
import { alignMorae } from './core/align'
import { findPhrases } from './core/phrases'
import { deserializeTrack, serializeTrack, sliceTrack, toSemitones } from './core/track'
import { encodeWav, WavReader } from './core/wav'
import { analyzeMedia } from './media'
import { calibrateLatency, listMics, openMic } from './mic/mic'
import { toRomaji } from './text/kana'

export { MicError } from './mic/mic'

const base = () => new URL(import.meta.env.BASE_URL || './', document.baseURI).href
const worklet = () => new URL('engine/capture-worklet.js', base()).href

let main: EngineWorker | undefined
let ready: Promise<void> | undefined
/** The long-lived worker with the dictionary and the model; restarted if it ever dies. */
async function brain(): Promise<EngineWorker> {
  if (!main || main.failed) { main = new EngineWorker(); ready = undefined }
  const w = main
  ready ??= w.call('init', { base: base(), text: true }).catch((e) => { ready = undefined; throw e })
  await ready
  return w
}

export const engine: EngineApi = {
  async init() { await brain() },
  analyzeMedia: (url, opts) => analyzeMedia(new URL(url, document.baseURI).href, opts, base()),
  async analyzeSamples(samples, sampleRate) { return (await brain()).call('samples', { samples, sampleRate }) },
  serializeTrack,
  deserializeTrack,
  loadSamples: (url, start, end) => new WavReader(new URL(url, document.baseURI).href).read(Math.round(Math.max(0, start) * 16000), Math.round(Math.max(0, end) * 16000)),
  findPhrases,
  listMics,
  openMic: (id) => openMic(worklet(), id),
  calibrateLatency: (id) => calibrateLatency(worklet(), id),
  async analyzeText(text) { return (await brain()).call('text', { text }) },
  async searchWords(q) { return (await brain()).call('search', q) },
  async wordEntry(w) { return (await brain()).call('entry', w) },
  alignMorae,
  async placeMorae(line, track, start, end, words, samples) { return (await brain()).call('align', { line, track: sliceTrack(track, start - 0.5, end + 0.5), start, end, words, samples }) },
  toSemitones,
  async scoreTake(input) {
    // Only the neighbourhood of the line travels to the worker, not a whole film's pitch.
    const reference = sliceTrack(input.reference, input.start - 0.5, input.end + 0.5)
    const { strictness, songMode, latencyMs } = input.settings
    return (await brain()).call('score', { ...input, reference, settings: { strictness, songMode, latencyMs } })
  },
  async correctPitch(take, original, places, rate, middleHz) { return (await brain()).call('correct', { take, melody: { original, places, middleHz }, rate }) },
  async measurePair(take, short, long, kind) { return (await brain()).call('pair', { take, short, long, kind }) },
  async measureMelody(take, kana) { return (await brain()).call('melody', { take, kana }) },
  async judgeOnset(take, kana, at, target) { return (await brain()).call('onset', { take, kana, at, target }) },
  encodeWav,
  toRomaji,
}
