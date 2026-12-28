import { describe, expect, it } from 'vitest'
import type { LivePitchFrame } from '../../src/shared/types'
import swift from './swiftf0-reference.json'
import { resample } from '../../src/engine/core/dsp'
import { LIVE_HOP, LIVE_WINDOW, LiveTracker } from '../../src/engine/core/live'
import { detect, detectFrames } from '../../src/engine/core/swiftf0'
import { cleanPitch, deserializeTrack, serializeTrack, toSemitones } from '../../src/engine/core/track'
import { encodeWav, pcm16ToFloat } from '../../src/engine/core/wav'
import { chunkOrder } from '../../src/engine/media'
import { revive } from '../../src/renderer/src/lib/geometry'
import { runModel, trackOf, wav } from './helpers'

const tone = (hz: number, sec: number, rate: number) => Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / rate))

describe('pitch', () => {
  it('matches the Python package', async () => {
    const r = await detect(runModel, wav('tests/fixtures/ame_ref_with_music.wav').samples, 60, 1100)
    expect(r.hz.length).toBe(swift.hz.length)
    r.hz.forEach((h, i) => { expect(Math.abs(1200 * Math.log2(h / swift.hz[i]))).toBeLessThan(0.2); expect(Math.abs(r.confidence[i] - swift.confidence[i])).toBeLessThan(1e-3); expect(Math.abs(r.energyDb[i] - swift.db[i])).toBeLessThan(0.01) })
  })
  it('gives the same answer in chunks', async () => {
    const x = wav('tests/fixtures/ame_ref.wav').samples, n = Math.floor(x.length / 256), whole = await detect(runModel, x, 60, 1100)
    const part = await detectFrames(runModel, (a, b) => x.subarray(a, Math.min(b, x.length)), 60, 120, n, 60, 1100)
    for (let i = 0; i < 60; i++) expect(Math.abs(part.hz[i] - whole.hz[60 + i])).toBeLessThan(0.05)
  })
  it('resamples without aliasing or shift', () => {
    for (const rate of [44100, 48000, 96000, 22050]) {
      const y = resample(tone(440, 0.5, rate), rate, 16000), want = tone(440, 0.5, 16000)
      expect(y.length).toBe(8000)
      for (let i = 200; i < 7800; i++) expect(Math.abs(y[i] - want[i])).toBeLessThan(0.002)
    }
    const alias = resample(tone(11000, 0.5, 48000), 48000, 16000)
    expect(Math.max(...alias.subarray(200, 7800))).toBeLessThan(0.002)
  })
  it('repairs a short octave slip but leaves real movement', () => {
    const n = 100, hz = new Float32Array(n).fill(200), confidence = new Float32Array(n).fill(0.9), energyDb = new Float32Array(n).fill(-20)
    hz.fill(400, 40, 46); for (let i = 70; i < 100; i++) hz[i] = 200 * 2 ** (-(i - 70) / 36)
    confidence.fill(0.1, 0, 10); confidence[4] = 0.9
    const c = cleanPitch({ hz, confidence, energyDb })
    expect(c[43]).toBeCloseTo(200, 0); expect(c[4]).toBe(0); expect(c[98]).toBeCloseTo(hz[98], 0)
  })
  it('stores tracks compactly and rejects damaged data', async () => {
    const t = await trackOf(wav('tests/fixtures/ame_ref.wav').samples), s = JSON.parse(JSON.stringify(serializeTrack(t))), back = deserializeTrack(s)!
    t.hz.forEach((h, i) => { if (h) expect(Math.abs(1200 * Math.log2(back.hz[i] / h))).toBeLessThan(1); else expect(back.hz[i]).toBe(0) })
    expect(JSON.stringify(s).length / t.hz.length).toBeLessThan(7)
    for (const bad of [null, 3, {}, { ...s, version: 0 }, { ...s, pitch: 'AAA' }, { ...s, frames: 7 }]) expect(deserializeTrack(bad)).toBeNull()
  })
  it('follows a voice through its unsure edges, and keeps a quick loud kana', () => {
    const raw = (rows: [number, number, number][]) => ({ hz: Float32Array.from(rows, (r) => r[0]), confidence: Float32Array.from(rows, (r) => r[1]), energyDb: Float32Array.from(rows, (r) => r[2]) })
    const quiet = Array.from({ length: 6 }, (): [number, number, number] => [380, 0.01, -66])
    const heard = (rows: [number, number, number][]) => [...cleanPitch(raw([...quiet, ...rows, ...quiet]))].filter((h) => h > 0).length
    // a deep voice: 88 to 100 Hz
    expect(heard([[100, 0.35, -32], [98, 0.8, -30], [95, 0.97, -29], [92, 0.9, -30], [90, 0.4, -36], [88, 0.25, -42]])).toBe(6)
    // the pitch does not run on, or the sound is all but gone
    expect(heard([[160, 0.35, -32], [98, 0.8, -30], [95, 0.97, -29], [92, 0.9, -30], [90, 0.4, -60]])).toBe(3)
    expect(heard([[100, 0.9, -29], [98, 0.9, -29]])).toBe(2)
    expect(heard([[100, 0.6, -29], [98, 0.55, -29]])).toBe(0)
    // the hiss of し, which looks a little like a steady high pitch
    expect(heard([[379, 0.18, -31], [381, 0.39, -30], [381, 0.57, -29], [382, 0.46, -30], [379, 0.24, -32]])).toBe(0)
  })
  it('draws relative to the speaker', async () => {
    const a = toSemitones(await trackOf(wav('tests/fixtures/ame_ref.wav').samples), 0, 3.4), b = toSemitones(await trackOf(wav('tests/fixtures/ame_higher_voice.wav').samples), 0, 3.4)
    expect(12 * Math.log2(b.centreHz / a.centreHz)).toBeCloseTo(7, 0)
  })
  it('tracks live audio close to the model', async () => {
    for (const f of ['ame_ref', 'ame_higher_voice', 'ame_lower_voice']) {
      const x = wav(`tests/fixtures/${f}.wav`).samples, t = await trackOf(x), live = new LiveTracker(), e: number[] = []
      let before = 0
      for (let i = LIVE_WINDOW; i < x.length; i += LIVE_HOP) { const v = live.frame(x.subarray(i - LIVE_WINDOW, i)); if (v.hz && before) expect(Math.abs(12 * Math.log2(v.hz / before))).toBeLessThan(6); before = v.hz; const h = t.hz[Math.round((i - LIVE_WINDOW / 2) / 256)]; if (h > 0 && v.hz > 0) e.push(Math.abs(12 * Math.log2(v.hz / h))) }
      e.sort((p, q) => p - q)
      expect(e[e.length >> 1]).toBeLessThan(0.4); expect(e[Math.floor(e.length * 0.94)]).toBeLessThan(1.5)
    }
  })
  it('draws a quiet, deep voice live from its first moment', async () => {
    const x = resample(wav('tests/fixtures/ame_lower_voice.wav').samples, 16000 * 0.8, 16000).map((v) => v * 0.12), t = await trackOf(x), live = new LiveTracker(), frames: LivePitchFrame[] = []
    for (let i = LIVE_WINDOW; i < x.length; i += LIVE_HOP) { frames.push({ t: (i - LIVE_WINDOW / 2) / 16000, ...live.frame(x.subarray(i - LIVE_WINDOW, i)) }); revive(frames) }
    let seen = 0, all = 0
    t.hz.forEach((h, i) => { const f = frames[Math.round((i * 256 + 128 - LIVE_WINDOW / 2) / LIVE_HOP)]; if (h > 0 && f) { all++; if (f.hz > 0) seen++ } })
    expect(all).toBeGreaterThan(60); expect(seen / all).toBeGreaterThan(0.88)
  })
  it('writes a WAV that reads back', () => {
    const b = encodeWav({ samples: Float32Array.of(0, 0.5, -0.5, 2), sampleRate: 48000 }), v = new DataView(b)
    expect(b.byteLength).toBe(52); expect(v.getUint32(24, true)).toBe(48000); expect(v.getUint32(40, true)).toBe(8)
    expect([...pcm16ToFloat(new Uint8Array(b, 44))].map((s) => Math.round(s * 100) / 100)).toEqual([0, 0.5, -0.5, 1])
  })
  it('starts work at the playhead and covers every chunk once', () => {
    const o = chunkOrder(9, 4)
    expect(o.slice(0, 4)).toEqual([4, 5, 3, 6]); expect([...o].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(chunkOrder(3, 99)).toHaveLength(3)
  })
})
