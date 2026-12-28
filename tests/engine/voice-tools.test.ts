import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ffmpeg from 'ffmpeg-static'
import { describe, expect, it } from 'vitest'
import { alignMorae } from '../../src/engine/core/align'
import { shiftPitch, wantedPitch } from '../../src/engine/core/correct'
import { hzToSt, median, SR } from '../../src/engine/core/dsp'
import { judgePair, measurePair, paceOf } from '../../src/engine/core/pairs'
import { analyzeLine } from '../../src/engine/text/analyze'
import { parseBook } from '../../src/renderer/src/lib/lessons'
import { AME, grade, textTools, trackOf, wav } from './helpers'

describe('the corrected voice', () => {
  const correct = async (take: string) => {
    const before = await grade('ame_ref', take)
    const x = wav(`tests/fixtures/${take}.wav`).samples, ref = wav('tests/fixtures/ame_ref.wav').samples, sec = ref.length / SR
    const timings = alignMorae(analyzeLine(AME, await textTools()), await trackOf(ref), 0, sec, undefined, ref)
    const places = before.morae.flatMap((m): [number, number][] => (m.takeStart === undefined ? [] : [[m.takeStart, timings[m.index].start]]))
    const track = await trackOf(x), wanted = wantedPitch(track, { original: before.original, places })!
    return { before, x, track, wanted, y: shiftPitch(x, SR, track, wanted) }
  }
  it.each(['ame_flat', 'ame_inverted', 'take_ame_candy'])('gives %s the melody of the original', async (take) => {
    const { before, y } = await correct(take)
    const after = await grade('ame_ref', y)
    expect(before.parts.melody).toBeLessThan(65)
    expect(after.parts.melody).toBeGreaterThan(80)
    expect(after.parts.sound).toBeGreaterThan(before.parts.sound - 8)
  })
  it('keeps the learner’s own height, length and silence', async () => {
    const { x, y, track, wanted } = await correct('ame_lower_voice')
    expect(y.length).toBe(x.length)
    const now = await trackOf(y), st = (v: Float32Array) => median([...v].filter((h) => h > 0).map(hzToSt))
    expect(Math.abs(st(now.hz) - st(track.hz))).toBeLessThan(1)
    const off: number[] = []
    for (let i = 0; i < track.hz.length; i++) if (wanted[i] > 0 && now.hz[i] > 0) off.push(Math.abs(hzToSt(now.hz[i]) - hzToSt(wanted[i])))
    expect(median(off)).toBeLessThan(0.3)
    for (let i = 0; i < SR * 0.04; i++) expect(y[i]).toBe(x[i])
  })
  it('has nothing to do without a voice', async () => {
    const quiet = await trackOf(wav('tests/fixtures/silence.wav').samples)
    expect(wantedPitch(quiet, { original: [{ t: 0, st: 0 }, { t: 0.1, st: 1 }, { t: 0.2, st: 0 }], places: [[0, 0], [1, 1]] })).toBeNull()
  })
})

describe('sound pairs', () => {
  const book = parseBook(JSON.parse(readFileSync('public/lessons/lessons.json', 'utf8')))
  const sound = (file: string) => { const b = execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-i', `public/lessons/${file}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
  it('tells real recordings of both words apart', async () => {
    let wrong = 0, sure = 0, all = 0
    for (const l of book.lessons.filter((x) => x.drills)) for (const [i, pair] of l.pairs!.entries()) {
      if (i % 3) continue
      const { kind, mid } = l.drills![i], [short, long] = pair.map((ids) => book.clips.get(ids[0])!)
      for (const [side, c] of [['short', short], ['long', long]] as const) {
        const x = sound(c.file), { verdict } = judgePair(measurePair(x, await trackOf(x), short.kana, long.kana, kind), mid, kind)
        all++
        if (verdict !== 'between') sure++
        if (verdict !== 'between' && verdict !== side) wrong++
      }
    }
    expect(sure / all).toBeGreaterThan(0.6)
    expect(wrong / sure).toBeLessThan(0.05)
  })
  it('takes a short word that is said slowly for a short one', async () => {
    const slowly = (file: string, tempo: number) => { const b = execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-i', `public/lessons/${file}`, '-af', `atempo=${tempo}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
    const wrong = { before: 0, now: 0, long: 0 }
    let all = 0
    for (const l of book.lessons.filter((x) => x.drills)) for (const [i, pair] of l.pairs!.entries()) {
      if (i % 3) continue
      const { kind, mid } = l.drills![i], [short, long] = pair.map((ids) => book.clips.get(ids[0])!)
      const lengths = [short, long].map((c) => c.times.map(([a, b]) => b - a))
      const x = slowly(short.file, 0.7), m = measurePair(x, await trackOf(x), short.kana, long.kana, kind), pace = paceOf(m, lengths[0], lengths[1])
      const y = sound(long.file), n = measurePair(y, await trackOf(y), short.kana, long.kana, kind), own = paceOf(n, lengths[0], lengths[1])
      all++
      if (judgePair(m, mid, kind).verdict === 'long') wrong.before++
      if (judgePair(m, mid, kind, pace === undefined ? [] : [pace]).verdict === 'long') wrong.now++
      if (judgePair(n, mid, kind, own === undefined ? [] : [own]).verdict === 'short') wrong.long++
    }
    expect(all).toBeGreaterThan(15)
    expect(wrong.now / all).toBeLessThan(0.08)
    expect(wrong.now).toBeLessThan(wrong.before)
    expect(wrong.long / all).toBeLessThan(0.05)
  })
})
