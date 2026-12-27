import { describe, expect, it } from 'vitest'
import type { LineText, MoraResult, TakeMeta } from '../../src/shared/types'
import { splitMorae } from '../../src/renderer/src/lib/kana'
import { describeDelta, describeMora, extendPick, graphScale, medianDeltas, originalHeights, pickCount, pickMorae, pickText, placeMorae, segments, signed, spanOf, wholeTakes, wordsOf, yourHeights } from '../../src/renderer/src/lib/wordgraph'

const text = (...words: [string, string][]): LineText => {
  const out: LineText = { text: words.map((w) => w[0]).join(''), tokens: [], morae: [] }
  words.forEach(([surface, reading], tokenIndex) => {
    const m = splitMorae(reading)
    out.tokens.push({ surface, reading, furigana: [{ text: surface }], pos: '', moraStart: out.morae.length, moraCount: m.length })
    out.morae.push(...m.map((kana) => ({ kana, tokenIndex })))
  })
  return out
}
const line = text(['すみません', 'すみません'], ['、', ''], ['駅', 'えき'], ['は', 'は'], ['どこ', 'どこ'], ['。', ''])
const take = (kana: string, deltas: (number | undefined)[], o: Partial<TakeMeta> = {}): TakeMeta => ({
  id: '1', mediaId: 'm', cueId: 'c', cueText: '', cueStart: 0, cueEnd: 1, mode: 'shadow', total: 80, grade: 'B', parts: { melody: 1, rhythm: 1, sound: 1 }, createdAt: 0,
  morae: [...kana].map((k, i) => ({ kana: k, deltaSt: deltas[i] })), ...o,
})

describe('words of a line', () => {
  it('leaves punctuation out but keeps token numbers', () => {
    expect(wordsOf(line).map((w) => [w.token, w.from, w.count])).toEqual([[0, 0, 5], [2, 5, 2], [3, 7, 1], [4, 8, 2]])
  })
  it('grows, shrinks and names a pick', () => {
    expect(extendPick(null, 2)).toEqual({ from: 2, to: 2 })
    expect(extendPick({ from: 2, to: 2 }, 4)).toEqual({ from: 2, to: 4 })
    expect(extendPick({ from: 2, to: 4 }, 0)).toEqual({ from: 0, to: 4 })
    expect(extendPick({ from: 2, to: 4 }, 3)).toEqual({ from: 2, to: 3 })
    expect(spanOf(4, 2)).toEqual({ from: 2, to: 4 })
    expect(pickMorae(line, { from: 0, to: 3 })).toEqual({ from: 0, count: 8 })
    expect(pickMorae(line, { from: 1, to: 1 })).toBeNull()
    expect(pickMorae(line, { from: 9, to: 9 })).toBeNull()
    expect(pickText(line, { from: 0, to: 2 })).toBe('すみません、駅')
    expect(pickText(line, { from: 4, to: 5 })).toBe('どこ')
    expect(pickCount(line, { from: 0, to: 2 })).toBe(2)
  })
})

describe('graph values', () => {
  it('has no height where the original has no pitch', () => {
    const points = [{ t: 0, st: 1 }, { t: 0.1, st: 1 }, { t: 0.5, st: null }, { t: 1, st: 3 }]
    const timings = [{ start: 0, end: 0.3 }, { start: 0.4, end: 0.8 }, { start: 0.9, end: 1.2 }]
    expect(originalHeights(points, timings, [1, 2, 3])).toEqual([1, null, 3])
    const tail = Array.from({ length: 10 }, (_, i) => ({ t: 0.4 + i * 0.016, st: i < 2 ? 4 : null }))
    expect(originalHeights(tail, [{ start: 0.4, end: 0.56 }], [4])).toEqual([null])
    expect(originalHeights([], timings, [0, 0, 0])).toEqual([null, null, null])
  })
  it('shows a voice where the original only whispers, and says how it was judged', () => {
    expect(yourHeights([null, 2, null], [undefined, 1, undefined], [0.5, 9])).toEqual([0.5, 3, null])
    expect(describeMora('こ', { index: 0, verdict: 'great', noPitch: 'original' })).toMatch(/^Sounds right: the original has no pitch/)
    expect(describeMora('う', { index: 0, verdict: 'unscored', noPitch: 'yours' })).toMatch(/not clearly enough/)
  })
  it('uses whole takes of the same kana only', () => {
    const all = [take('えき', [1, 2]), take('えき', [1, 2], { part: { from: 0, to: 0 } }), take('えきは', [1, 2, 3]), take('えさ', [1, 2]), take('えき', [1, 2], { cueId: 'other' })]
    expect(wholeTakes(all, 'c', ['え', 'き'])).toEqual([all[0]])
  })
  it('takes the middle of what was heard', () => {
    expect(medianDeltas([take('えき', [1, undefined]), take('えき', [5, undefined]), take('えき', [2, -3])], 2)).toEqual([2, -3])
    expect(medianDeltas([], 2)).toEqual([undefined, undefined])
  })
  it('puts practised words in their place in the line', () => {
    const m = (index: number): MoraResult => ({ index, deltaSt: index, verdict: 'ok' })
    expect(placeMorae([m(0), m(1)], 2, 4).map((x) => x?.deltaSt)).toEqual([undefined, undefined, 0, 1])
    expect(placeMorae([m(0), m(1)], 3, 4)).toHaveLength(4)
  })
  it('adds the difference to the original and breaks lines at gaps', () => {
    const yours = yourHeights([1, null, 3, 4], [0.5, 1, undefined, -1])
    expect(yours).toEqual([1.5, null, null, 3])
    expect(segments(yours)).toEqual([[0], [3]])
    expect(segments([1, 2, null, 3])).toEqual([[0, 1], [3]])
  })
  it('shows at least eight semitones and thins the gridlines when low', () => {
    const flat = graphScale([[0, 0.5]], 300)
    expect(flat.hi - flat.lo).toBeCloseTo(8)
    const tall = graphScale([[-6, 9]], 400)
    const low = graphScale([[-6, 9]], 90)
    expect(tall.lo).toBeLessThan(-6)
    expect(tall.hi).toBeGreaterThan(9)
    expect(low.ticks.length).toBeLessThan(tall.ticks.length)
    expect(graphScale([[null]], 100).ticks).toContain(0)
  })
  it('says it in words', () => {
    expect(describeDelta(null, 1, false)).toMatch(/no clear pitch/)
    expect(describeDelta(0, undefined, true)).toBe('Not heard in your takes')
    expect(describeDelta(0, 2.14, true)).toBe('Usually 2.1 semitones too high')
    expect(describeDelta(0, -0.2, false)).toBe('Matches the original')
    expect([signed(1.23), signed(-2), signed(-0.01)]).toEqual(['+1.2', '−2.0', '0'])
  })
})
