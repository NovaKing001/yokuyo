import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ffmpeg from 'ffmpeg-static'
import { describe, expect, it } from 'vitest'
import { beginning, heardFall, judgeAccent, judgePitchPair, likelyFalls, measureMelody, readMelody } from '../../src/engine/core/accent'
import { clipFall, parseBook } from '../../src/renderer/src/lib/lessons'
import { trackOf } from './helpers'

const book = parseBook(JSON.parse(readFileSync('public/lessons/lessons.json', 'utf8')))
const sound = (file: string) => { const b = execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-i', `public/lessons/${file}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const measure = async (file: string, kana: string[]) => { const x = sound(file); return measureMelody(x, await trackOf(x), kana) }

describe('the accent of a word that was said', () => {
  it('tells which word of a pitch pair it was', async () => {
    for (const [id, least] of [['pairs', 0.85], ['particle', 0.7], ['more-pairs', 0.7]] as const) {
      let right = 0, wrong = 0, lost = 0, all = 0
      for (const pair of book.lessons.find((l) => l.id === id)!.pairs!) {
        const [a, b] = pair.map((ids) => book.clips.get(ids[0])!)
        for (const [c, other] of [[a, b], [b, a]]) {
          const m = await measure(c.file, c.kana)
          if (!m?.fits) { lost++; all++; continue }
          const { heard } = judgePitchPair(m.heights, [clipFall(c), clipFall(other)])
          all++
          if (heard === clipFall(c)) right++
          else if (heard !== undefined) wrong++
        }
      }
      expect(right / all, id).toBeGreaterThan(least)
      expect(wrong / all, id).toBeLessThan(0.05)
      expect(lost / all, id).toBeLessThan(0.1)
    }
  }, 120000)
  it('notices another word', async () => {
    const candy = book.clips.get('w001')!
    expect((await measure(candy.file, candy.kana))!.fits).toBe(true)
    expect((await measure(candy.file, ['し', 'こ', 'く']))!.fits).toBe(false)
  })
  it('compares a take with the original, lively or timid', async () => {
    const rain = (await measure('w000.mp3', ['あ', 'め']))!.heights, candy = (await measure('w001.mp3', ['あ', 'め']))!.heights
    for (const size of [1, 0.6]) {
      const said = (v: number[]) => v.map((x) => x * size)
      expect(judgeAccent(said(rain), rain, 1)).toEqual({ verdict: 'right' })
      expect(judgeAccent(said(candy), rain, 1)).toEqual({ verdict: 'wrong', heard: 0 })
      expect(judgeAccent(said(candy), candy, 0).verdict).toBe('right')
    }
    expect(judgeAccent(rain, candy, 0)).toEqual({ verdict: 'wrong', heard: 1 })
  })
  it('never calls a copy of a flat original wrong', () => {
    // In the middle of a sentence even 雨 may fall by just two semitones.
    const original = [0.9, 1, 1, 0.8, 0.2, -0.6, -1.4, -1.9]
    expect(judgeAccent(original, original, 1).verdict).not.toBe('wrong')
  })
  it('reads four heights from each kana', () => {
    const points = Array.from({ length: 41 }, (_, i) => ({ t: i * 0.01, st: i > 18 && i < 22 ? null : i < 20 ? 4 : 0 }))
    const times = [{ start: 0, end: 0.2 }, { start: 0.2, end: 0.4 }]
    const m = readMelody(points, times)!
    expect(m.length).toBe(8)
    expect(m[0] - m[7]).toBeCloseTo(4)
    expect(m.reduce((a, b) => a + b, 0)).toBeCloseTo(0)
    expect(beginning(m, 1)).toEqual([0, 0, 0, 0].map((v) => expect.closeTo(v, 5)))
    expect(readMelody(points.map((p) => ({ ...p, st: null })), times)).toBeNull()
    expect(likelyFalls(m).indexOf(Math.max(...likelyFalls(m)))).toBe(1)
    // 花 alone sounds like 鼻
    expect([heardFall(2, 2), heardFall(2, 3), heardFall(0, 3)]).toEqual([0, 2, 0])
  })
})
