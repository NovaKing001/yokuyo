import { describe, expect, it } from 'vitest'
import timings from '../fixtures/timings.json'
import { median } from '../../src/engine/core/dsp'
import { guessTimes, spokenTimes, timesFromWords } from '../../src/engine/core/spoken'
import { analyzeLine } from '../../src/engine/text/analyze'
import { AME, join, KYO, silence, textTools, wav } from './helpers'

const line = async (t: string) => analyzeLine(t, await textTools())
const sound = (file: string) => wav(`tests/fixtures/${file}.wav`).samples

describe('spokenTimes', () => {
  it('hears when each kana is said without the pitch model', async () => {
    for (const [f, k, text] of [['ame_ref', 'ame_ref', AME], ['ame_ref_with_music', 'ame_ref', AME], ['other_sentence', 'other_sentence', KYO]] as const) {
      const x = sound(f), sec = x.length / 16000
      // 10 s into a film, with a little silence on both sides
      const r = spokenTimes({ line: await line(text), start: 10, end: 10 + sec, sound: { samples: join(silence(0.3), x, silence(0.3)), from: 9.7 } })
      expect(r.by, f).toBe('sound')
      const e = r.timings.map((m, i) => Math.abs(m.start - 10 - timings[k].morae[i][0]))
      expect(median(e), f).toBeLessThan(0.02)
      // over music, a single kana can be off by more
      expect(e.filter((v) => v > 0.12).length, f).toBeLessThan(f.includes('music') ? 3 : 1)
    }
  })
  it('does not trust the sound when something else is said', async () => {
    const x = sound('ame_ref')
    expect(spokenTimes({ line: await line(KYO), start: 0, end: x.length / 16000, sound: { samples: x, from: 0 } }).by).toBe('guess')
    expect(spokenTimes({ line: await line(AME), start: 0, end: 3, sound: { samples: silence(3), from: 0 } }).by).toBe('guess')
  })
  it('takes karaoke times as they are', async () => {
    const l = await line('雨が降る'), words = [{ text: '雨', start: 1, end: 1.4 }, { text: 'が', start: 1.4, end: 2 }, { text: '降', start: 3, end: 3.2 }, { text: 'る', start: 3.2, end: 4 }]
    const r = spokenTimes({ line: l, start: 1, end: 4, words, exact: true, sound: { samples: silence(3), from: 1 } })
    expect(r.by).toBe('words')
    expect(r.timings.map((m) => +m.start.toFixed(2))).toEqual([1, 1.2, 1.4, 3, 3.5])
    expect(r.timings.at(-1)!.end).toBeCloseTo(4)
  })
  it('leaves words alone that are not those of the line', async () => {
    expect(timesFromWords(await line('雨が降る'), [{ text: '雪が', start: 0, end: 1 }, { text: '降る', start: 1, end: 2 }])).toBeNull()
    expect(timesFromWords(await line('雨が 降る'), [{ text: '雨が', start: 0, end: 1 }, { text: ' 降る', start: 1, end: 2 }])).toHaveLength(5)
  })
  it('does not stretch a short line over a long pause', async () => {
    const t = guessTimes(await line('雨が降る'), 10, 20)
    expect(t[0].start).toBe(10)
    expect(t.at(-1)!.end).toBeLessThan(11)
    expect(spokenTimes({ line: await line('……'), start: 0, end: 1 }).timings).toEqual([])
  })
})
