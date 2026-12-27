import { describe, expect, it } from 'vitest'
import timings from '../fixtures/timings.json'
import sample from '../../public/sample/first-lines.json'
import { alignMorae } from '../../src/engine/core/align'
import { median } from '../../src/engine/core/dsp'
import { findPhrases } from '../../src/engine/core/phrases'
import { sliceTrack } from '../../src/engine/core/track'
import { analyzeLine } from '../../src/engine/text/analyze'
import { textTools, trackOf, wav } from './helpers'

const errors = async (file: string, key: keyof typeof timings, samples: boolean) => {
  const x = wav(`tests/fixtures/${file}.wav`).samples, line = analyzeLine(timings[key].text, await textTools())
  const t = alignMorae(line, await trackOf(x), 0, x.length / 16000, undefined, samples ? x : undefined)
  expect(t).toHaveLength(timings[key].morae.length)
  for (let i = 1; i < t.length; i++) expect(t[i].start).toBeGreaterThanOrEqual(t[i - 1].end - 1e-6)
  return t.map((m, i) => Math.abs(m.start - timings[key].morae[i][0]) * 1000)
}
describe('alignMorae', () => {
  it('places morae within a few hundredths of a second', async () => {
    for (const [f, k] of [['ame_ref', 'ame_ref'], ['other_sentence', 'other_sentence'], ['ame_ref_with_music', 'ame_ref'], ['ame_higher_voice', 'ame_ref']] as const) {
      const e = await errors(f, k, true)
      expect(median(e), f).toBeLessThan(15); expect(Math.max(...e), f).toBeLessThan(90)
    }
  })
  it('still works from the track alone', async () => { expect(median(await errors('ame_ref', 'ame_ref', false))).toBeLessThan(30) })
  it('leans on caption word times', async () => {
    const x = wav('tests/fixtures/ame_ref.wav').samples, line = analyzeLine(timings.ame_ref.text, await textTools()), m = timings.ame_ref.morae
    const t = alignMorae(line, await trackOf(x), 0, x.length / 16000, [{ text: '雨が', start: m[0][0], end: m[2][1] }, { text: '降っているから、', start: m[3][0], end: m[9][1] }, { text: '傘を', start: m[10][0], end: m[12][1] }], undefined)
    expect(Math.abs(t[3].start - m[3][0])).toBeLessThan(0.05); expect(Math.abs(t[10].start - m[10][0])).toBeLessThan(0.05)
  })
  it('copes with hopeless input', async () => {
    const x = new Float32Array(1600), line = analyzeLine(timings.ame_ref.text, await textTools())
    expect(alignMorae(line, await trackOf(x), 0, 0.1, undefined, x)).toHaveLength(line.morae.length)
    expect(alignMorae(analyzeLine('♪', await textTools()), await trackOf(x), 0, 0.1)).toEqual([])
  })
})
describe('findPhrases', () => {
  const check = (cues: { start: number; end: number; text: string }[], bound: number) => {
    // every real line starts and ends near a cut, whatever it is grouped with
    const near = (t: number, k: 'start' | 'end') => Math.min(...cues.map((c) => Math.abs(c[k] - t)))
    const hits = sample.filter((s) => near(s.start, 'start') < bound && near(s.end, 'end') < bound).length
    for (const c of cues) { expect(c.end - c.start).toBeLessThanOrEqual(7.5); expect(c.text).toBe('') }
    for (let i = 1; i < cues.length; i++) expect(cues[i].start).toBeGreaterThanOrEqual(cues[i - 1].end - 1e-6)
    return hits
  }
  it('cuts the sample lesson into its lines', async () => {
    const cues = findPhrases(await trackOf(wav('public/sample/first-lines.wav').samples))
    expect(check(cues, 0.3)).toBe(sample.length)
  })
  it('also over music', async () => {
    const x = wav('public/sample/first-lines.wav').samples.slice()
    for (let i = 0; i < x.length; i++) { const t = i / 16000, r = [130.8, 146.8, 110, 98][Math.floor(t / 2) % 4]; x[i] += 0.02 * (Math.sin(2 * Math.PI * r * t) + Math.sin(2 * Math.PI * r * 1.5 * t) + 0.5 * Math.sin(2 * Math.PI * r * 2.52 * t)) }
    expect(check(findPhrases(await trackOf(x)), 0.4)).toBeGreaterThanOrEqual(6)
  })
  it('returns nothing for silence', async () => {
    expect(findPhrases(await trackOf(new Float32Array(48000)))).toEqual([])
    expect(findPhrases(sliceTrack(await trackOf(new Float32Array(48000)), 5, 6))).toEqual([])
  })
})
