import { describe, expect, it } from 'vitest'
import type { Cue, LineText, TakeMeta } from '@shared/types'
import { cueOf, listLength, move, rangeOf, sameSpot, stepIn, weakLines, type Spot } from '@/lib/playlist'

const take = (cueId: string, total: number, createdAt: number, more: Partial<TakeMeta> = {}) =>
  ({ id: `${cueId}${createdAt}`, mediaId: 'm', cueId, cueText: `線${cueId}`, cueStart: 1, cueEnd: 2, total, createdAt, ...more }) as TakeMeta
const cue = (id: string, start: number, end: number, text: string): Cue => ({ id, start, end, text })
const line: Spot = { mediaId: 'm', cueId: 'a', cueText: 'すみません、駅はどこですか。', cueStart: 5, cueEnd: 8 }
const part = { range: { from: 2, to: 3 }, text: '駅は' }

describe('the lines with the lowest scores', () => {
  it('goes by the latest takes, worst first', () => {
    const takes = [take('a', 20, 1), take('a', 70, 2), take('a', 80, 3), take('a', 90, 4), take('b', 50, 1), take('c', 95, 1), take('d', 60, 1)]
    const weak = weakLines(takes, [{ id: 'm' }], 10)
    expect(weak.map((w) => w.cueId)).toEqual(['b', 'd', 'a'])
    // 90, 80 and 70, the newest counting most; the 20 from long before is forgotten
    expect(weak[2].score).toBeCloseTo((90 + 80 * 0.6 + 70 * 0.36) / 1.96)
    expect(weakLines(takes, [{ id: 'm' }], 1)).toHaveLength(1)
  })
  it('leaves out single words, and recordings that are gone', () => {
    expect(weakLines([take('a', 10, 1, { part: { from: 0, to: 0 } })], [{ id: 'm' }], 10)).toEqual([])
    expect(weakLines([take('a', 10, 1)], [{ id: 'm', missing: true }], 10)).toEqual([])
    expect(weakLines([take('a', 10, 1)], [], 10)).toEqual([])
  })
})

describe('finding a line again', () => {
  it('takes the same line, also when its text was corrected or it was moved', () => {
    expect(cueOf(line, [cue('x', 0, 4, 'はい'), cue('a', 5, 8, line.cueText)])).toBe(1)
    expect(cueOf(line, [cue('a', 5, 8, 'すいません、駅はどこですか。')])).toBe(0)
    expect(cueOf(line, [cue('new', 9, 12, line.cueText)])).toBe(0)
  })
  it('does not take another line for it', () => {
    // Other subtitles, whose ids happen to be the same
    expect(cueOf(line, [cue('a', 50, 53, 'おはようございます')])).toBe(-1)
    expect(cueOf(line, [cue('new', 90, 93, line.cueText)])).toBe(-1)
    expect(cueOf(line, [])).toBe(-1)
  })
  it('finds picked words in the half they went to', () => {
    const halves = [cue('n1', 5, 6, 'すみません、'), cue('n2', 6, 8, '駅はどこですか。')]
    expect(cueOf({ ...line, part }, halves)).toBe(1)
    expect(cueOf(line, halves)).toBe(-1)
    const text = { tokens: ['駅', 'は', 'どこ', 'です', 'か', '。'].map((surface) => ({ surface, moraCount: surface === '。' ? 0 : 1 })) } as unknown as LineText
    expect(rangeOf(text, part)).toEqual({ from: 0, to: 1 })
    expect(rangeOf(text, { ...part, text: '傘は' })).toBeNull()
  })
  it('knows the line and some words of it apart', () => {
    expect(sameSpot(line, { ...line })).toBe(true)
    expect(sameSpot(line, { ...line, part })).toBe(false)
  })
})

it('goes through the list, and round when it repeats', () => {
  expect([stepIn(0, 1, 3, false), stepIn(2, 1, 3, false), stepIn(2, 1, 3, true), stepIn(0, -1, 3, false), stepIn(0, 1, 1, true)]).toEqual([1, null, 0, null, 0])
  expect(move(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  const list = ['a']
  expect(move(list, 0, 1)).toBe(list)
  expect(listLength([line, line], 10, 0.5, 0.5)).toBe(130)
})
