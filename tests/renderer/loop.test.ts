import { describe, expect, it } from 'vitest'
import type { LineText } from '@shared/types'
import type { LiveMark, LiveVerdict } from '@/lib/karaoke'
import { addMarks, blindRound, change, fadeShare, loopLength, loopOver, loopStatus, matches, nextRate, pauseAfter, pausesIn, slowStart, weakSpots, type Tally } from '@/lib/loop'

const s = { loopUntil: 'times' as const, loopTimes: 20, loopMinutes: 3 }

describe('loop mode', () => {
  it('stops after the last round', () => {
    expect(loopOver(s, { round: 19, sec: 999 })).toBe(false)
    expect(loopOver(s, { round: 20, sec: 1 })).toBe(true)
    // The number was turned down on the way
    expect(loopOver({ ...s, loopTimes: 5 }, { round: 9, sec: 1 })).toBe(true)
    expect(loopOver({ ...s, loopTimes: 0 }, { round: 1, sec: 1 })).toBe(true)
  })
  it('finishes the round in which the time runs out', () => {
    expect(loopOver({ ...s, loopUntil: 'minutes' }, { round: 90, sec: 179 })).toBe(false)
    expect(loopOver({ ...s, loopUntil: 'minutes' }, { round: 3, sec: 181 })).toBe(true)
  })
  it('goes on until it is stopped', () => {
    expect(loopOver({ ...s, loopUntil: 'stopped' }, { round: 500, sec: 9999 })).toBe(false)
  })
  it('says how far it is', () => {
    expect(loopStatus(s, { round: 7, sec: 30 })).toBe('Round 7 of 20')
    expect(loopStatus({ ...s, loopTimes: 5 }, { round: 7, sec: 30 })).toBe('Round 7 of 7')
    expect(loopStatus({ ...s, loopUntil: 'minutes' }, { round: 7, sec: 30 })).toBe('Round 7, 2:30 left')
    expect(loopLength(s)).toBe('20 times')
    expect(loopLength({ ...s, loopTimes: 1 })).toBe('1 time')
  })
})

describe('rounds without the graph', () => {
  const on = { loopHide: true, loopPause: 0.5 }
  it('come after every two with it, and only when asked for', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((r) => blindRound(on, r))).toEqual([false, false, true, false, false, true, false])
    expect([1, 2, 3, 6].some((r) => blindRound({ loopHide: false }, r))).toBe(false)
  })
  it('are followed by a pause that is long enough to see how it went', () => {
    expect(pauseAfter(on, 2, false)).toEqual({ sec: 0.5, showAt: null })
    const { sec, showAt } = pauseAfter({ ...on, loopPause: 0 }, 3, false)
    expect(sec - showAt!).toBeGreaterThanOrEqual(2.5)
    expect(pauseAfter({ ...on, loopPause: 5 }, 3, true).sec).toBe(5)
  })
  it('leave the pauses of other loops as they were', () => {
    const off = { loopHide: false, loopPause: 0.5 }
    expect(pauseAfter(off, 3, false)).toEqual({ sec: 0.5, showAt: null })
    expect(pauseAfter(off, 3, true)).toEqual({ sec: 0.7, showAt: null })
    expect(pausesIn({ ...off, loopPause: 2 }, 10)).toBe(20)
    expect(pausesIn(on, 3)).toBeGreaterThan(4)
  })
})

describe('fading', () => {
  it('starts full, ends in silence and never gets louder', () => {
    const all = Array.from({ length: 20 }, (_, i) => fadeShare(s, { round: i + 1, sec: 0 }))
    expect(all.slice(0, 4)).toEqual([1, 1, 1, 1])
    expect(all.slice(-4)).toEqual([0, 0, 0, 0])
    expect(all.every((v, i) => !i || v <= all[i - 1])).toBe(true)
  })
  it('goes by the clock when the loop does', () => {
    const m = { ...s, loopUntil: 'minutes' as const }
    expect(fadeShare(m, { round: 9, sec: 0 })).toBe(1)
    expect(fadeShare(m, { round: 9, sec: 90 })).toBe(0.5)
    expect(fadeShare(m, { round: 9, sec: 170 })).toBe(0)
  })
  it('keeps a single round audible', () => { expect(fadeShare({ ...s, loopTimes: 1 }, { round: 1, sec: 0 })).toBe(1) })
})

const mark = (verdict: LiveVerdict): LiveMark => ({ verdict, final: true, at: 0 })
const [on, off] = [mark('on'), mark('high')]
describe('speeding up', () => {
  it('gets faster only after a match, up to the usual speed', () => {
    expect(slowStart(1)).toBe(0.7)
    expect(slowStart(0.6)).toBe(0.5)
    expect(slowStart(0.5)).toBe(0.5)
    expect(nextRate(0.7, 1, true, 1)).toBe(0.75)
    expect(nextRate(0.7, 1, false, 2)).toBe(0.7)
    expect(nextRate(0.98, 1, true, 9)).toBe(1)
    expect(nextRate(0.9, 0.8, false, 1)).toBe(0.8)
  })
  it('goes by the rounds without a microphone', () => {
    expect(nextRate(0.7, 1, null, 1)).toBe(0.7)
    expect(nextRate(0.7, 1, null, 2)).toBe(0.75)
  })
  it('wants most of the line, and most of it right', () => {
    expect(matches([on, on, on, off])).toBe(true)
    expect(matches([on, off, on, off])).toBe(false)
    expect(matches([on, undefined, undefined, undefined])).toBe(false)
    expect(matches([])).toBe(false)
  })
})

describe('weak spots', () => {
  const text = { tokens: [{ surface: '雨', moraStart: 0, moraCount: 2 }, { surface: '、', moraStart: 2, moraCount: 0 }, { surface: 'から', moraStart: 2, moraCount: 2 }] } as unknown as LineText
  const rounds = (n: number, marks: (LiveMark | undefined)[]) => { const t: Tally[] = []; for (let i = 0; i < n; i++) addMarks(t, marks); return t }
  it('names the word around a kana that was missed again and again', () => {
    expect(weakSpots(text, rounds(4, [on, on, off, undefined]))).toEqual([{ range: { from: 2, to: 2 }, morae: [2], share: 1 }])
  })
  it('says nothing after too few rounds, or when all went well', () => {
    expect(weakSpots(text, rounds(2, [off, off, off, off]))).toEqual([])
    expect(weakSpots(text, rounds(9, [on, on, on, on]))).toEqual([])
  })
  it('counts from the first of the picked words', () => {
    expect(weakSpots(text, rounds(3, [off, on]), 2)[0].morae).toEqual([2])
  })
})

describe('weak words', () => {
  const tok = (list: [string, number][]) => { let at = 0; return { tokens: list.map(([surface, moraCount]) => { const t = { surface, moraStart: at, moraCount }; at += moraCount; return t }) } as unknown as LineText }
  const line = tok([['雨', 2], ['が', 1], ['降っ', 2], ['て', 1], ['いる', 2], ['から', 2]])
  const missed = (...at: number[]): Tally[] => Array.from({ length: 10 }, (_, i) => ({ seen: 4, missed: at.includes(i) ? 4 : 0 }))
  const words = (t: Tally[]) => weakSpots(line, t).map((w) => line.tokens.slice(w.range.from, w.range.to + 1).map((k) => k.surface).join(''))
  it('never offers half a word', () => {
    expect(words(missed(3))).toEqual(['降って'])
    expect(words(missed(5))).toEqual(['降って'])
    expect(words(missed(2))).toEqual(['雨が'])
  })
  it('joins neighbors while they stay short', () => {
    expect(words(missed(3, 6))).toEqual(['降っている'])
    expect(words(missed(3, 6, 8))).toEqual(['降っている', 'から'])
  })
})

it('does not call chance an improvement', () => {
  expect(change(70, 73)).toBe('About the same')
  expect(change(70, 80)).toBe('10 points better')
  expect(change(80, 70)).toBe('10 points lower')
})
