import type { EngineApi } from '@shared/types'
import { Brain, REST_SHORT } from './brain'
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

const brain = new Brain(() => new EngineWorker(), base)

export const engine: EngineApi = {
  init: () => brain.use(true, async () => {}),
  lighten: () => brain.lighten(),
  rest: (on) => brain.rest(on),
  hold: () => brain.hold(),
  analyzeMedia: (url, opts) => analyzeMedia(new URL(url, document.baseURI).href, opts, base()),
  analyzeSamples: (samples, sampleRate) => brain.use(true, (w) => w.call('samples', { samples, sampleRate })),
  serializeTrack,
  deserializeTrack,
  loadSamples: (url, start, end) => new WavReader(new URL(url, document.baseURI).href).read(Math.round(Math.max(0, start) * 16000), Math.round(Math.max(0, end) * 16000)),
  findPhrases,
  listMics,
  openMic: (id) => openMic(worklet(), id),
  calibrateLatency: (id) => calibrateLatency(worklet(), id),
  analyzeText: (text, aside, readings) => brain.use(false, (w) => w.call('text', { text, readings }), aside ? REST_SHORT : undefined),
  readingsAt: (text, at, readings) => brain.use(false, (w) => w.call('readings', { text, at, readings })),
  hearReadings: ({ text, start, end, words, kept }, samples, track) => brain.use(false, (w) => w.call('hear', {
    text, samples, kept, track: track && sliceTrack(track, start, end), words: words?.map((x) => ({ ...x, start: x.start - start, end: x.end - start })),
  })),
  searchWords: (q) => brain.use(false, (w) => w.call('search', q)),
  scanText: (text, at, readings) => brain.use(false, (w) => w.call('scan', { text, at, readings })),
  opensIn: (lines) => brain.use(false, (w) => w.call('opens', { lines })),
  haveEntry: (words) => brain.use(false, (w) => w.call('have', { words })),
  wordsIn: (words) => brain.use(false, (w) => w.call('clean', { words })),
  kanaOf: (words) => brain.use(false, (w) => w.call('kana', { words })),
  wordEntry: (word) => brain.use(false, (w) => w.call('entry', word)),
  alignMorae,
  placeMorae: (line, track, start, end, words, samples) => brain.use(true, (w) => w.call('align', { line, track: sliceTrack(track, start - 0.5, end + 0.5), start, end, words, samples })),
  spokenTimes: (input) => brain.use(false, (w) => w.call('spoken', input, input.sound ? [input.sound.samples.buffer as ArrayBuffer] : [])),
  toSemitones,
  async scoreTake(input) {
    // Only the neighbourhood of the line travels to the worker, not a whole film's pitch.
    const reference = sliceTrack(input.reference, input.start - 0.5, input.end + 0.5)
    const { strictness, songMode, latencyMs } = input.settings
    return brain.use(true, (w) => w.call('score', { ...input, reference, settings: { strictness, songMode, latencyMs } }))
  },
  correctPitch: (take, original, places, rate, middleHz) => brain.use(true, (w) => w.call('correct', { take, melody: { original, places, middleHz }, rate })),
  measurePair: (take, short, long, kind) => brain.use(true, (w) => w.call('pair', { take, short, long, kind })),
  measureMelody: (take, kana, inside) => brain.use(true, (w) => w.call('melody', { take, kana, inside })),
  judgeOnset: (take, kana, at, target) => brain.use(true, (w) => w.call('onset', { take, kana, at, target })),
  encodeWav,
  toRomaji,
}
