import { describe, expect, it } from 'vitest'
import type { Cue, LoopedEntry, Measure, TakeMeta } from '@shared/types'
import { checksToday, comparable, gap, lineNow, LINES_A_DAY, loopedLines, measureOf, sameLine, withGraph } from '@/lib/looped'
import { daysBack } from '@/progress/stats'

const NOON = new Date(2026, 2, 10, 12).getTime()
const day = (n: number) => daysBack(NOON, -n) + 12 * 3_600_000
const spot = { mediaId: 'm', cueId: 'c1', cueText: '雨が降る。', cueStart: 10, cueEnd: 12 }
const how = { text: spot.cueText, start: 10, end: 12, rate: 1, strictness: 0.5, song: false }
const cold = (score: number, at: number, line = 'a'): LoopedEntry => ({ line, cold: { ...how, score }, at })
const looped = (at: number, line = 'a', s = spot): LoopedEntry => ({ line, looped: s, at })
const dueIn = (log: LoopedEntry[]) => { const { due } = loopedLines(log)[0]; return due === Infinity ? Infinity : Math.round((due - daysBack(NOON, 0)) / 86_400_000) }
const cue = (o: Partial<Cue>): Cue => ({ id: 'c1', start: 10, end: 12, text: spot.cueText, ...o })
const take = (o: Partial<TakeMeta>): TakeMeta => ({ id: 't', mediaId: 'm', cueId: 'c1', cueText: spot.cueText, cueStart: 10, cueEnd: 12, mode: 'shadow', total: 90, grade: 'A', parts: { melody: 1, rhythm: 1, sound: 1 }, morae: [], rate: 1, alone: { strictness: 0.5, song: false }, createdAt: day(0), ...o })

describe('when a looped line comes up', () => {
  it('comes the next day, then after 3, 7, 16 and 35 days, and then it has stayed', () => {
    const log = [looped(day(0))]
    const seen: number[] = [dueIn(log)]
    while (Number.isFinite(seen.at(-1)) && seen.length < 9) { log.push(cold(85, day(seen.at(-1)!))); seen.push(dueIn(log)) }
    expect(seen).toEqual([1, 4, 11, 27, 62, Infinity])
  })
  it('starts over when it went wrong, and stays on its step in between', () => {
    const well = [looped(day(0)), cold(85, day(1)), cold(85, day(4))]
    expect(dueIn([...well, cold(64, day(11))])).toBe(12)
    expect(dueIn([...well, cold(70, day(11))])).toBe(18)
  })
  it('counts one take a day', () => {
    expect(loopedLines([looped(day(0)), cold(50, day(1)), cold(95, day(1) + 9)])[0]).toMatchObject({ step: 0, cold: { score: 50 } })
  })
  it('does not ask on the day of a loop, and keeps the place in the schedule', () => {
    const log = [looped(day(0)), cold(85, day(1)), looped(day(4))]
    expect(dueIn(log)).toBe(5)
    expect(loopedLines(log)[0].step).toBe(1)
    expect(dueIn([looped(day(0)), cold(85, day(1)), looped(day(2))])).toBe(4)
  })
  it('lets go of a line until it is looped again', () => {
    const log: LoopedEntry[] = [looped(day(0)), cold(85, day(1)), { line: 'a', drop: true, at: day(2) }]
    expect(checksToday(loopedLines(log), [], () => true, day(30))).toEqual([])
    expect(loopedLines([...log, looped(day(3))])[0]).toMatchObject({ dropped: false, step: 0 })
  })
  it('ignores checks of a line nobody looped', () => expect(loopedLines([cold(80, day(0))])).toEqual([]))
})

describe("today's checks", () => {
  const many = Array.from({ length: 25 }, (_, i) => looped(day(0), `l${i}`, { ...spot, cueId: `c${i}`, cueText: `文${i}`, cueStart: i * 10, cueEnd: i * 10 + 2 }))
  it('are only so many a day', () => {
    const lines = loopedLines(many)
    expect(checksToday(lines, [], () => true, day(1))).toHaveLength(LINES_A_DAY)
    const later = loopedLines([...many, cold(90, day(1), 'l0'), cold(90, day(1), 'l1')])
    expect(checksToday(later, [], () => true, day(1))).toHaveLength(LINES_A_DAY - 2)
  })
  it('leave out what cannot be played, and what was said after the original today', () => {
    const lines = loopedLines([looped(day(0))])
    expect(checksToday(lines, [], () => false, day(1))).toEqual([])
    expect(checksToday(lines, [take({ createdAt: day(1) - 60_000 })], () => true, day(1))).toEqual([])
    expect(checksToday(lines, [take({ createdAt: day(0) })], () => true, day(1))).toHaveLength(1)
  })
})

describe('finding a looped line again', () => {
  it('needs the same words', () => {
    expect(lineNow(spot, [cue({ id: 'x', start: 5 }), cue({})])).toBe(1)
    // Shifted subtitles keep their ids; another track has other ones at the same place.
    expect(lineNow(spot, [cue({ start: 13, end: 15 })])).toBe(0)
    expect(lineNow(spot, [cue({ id: 'x', start: 10.3 })])).toBe(0)
    // Corrected, split, or the same words said at another time
    expect(lineNow(spot, [cue({ text: '雪が降る。' })])).toBe(-1)
    expect(lineNow(spot, [cue({ text: '雨が', end: 11 }), cue({ id: 'e2', text: '降る。', start: 11 })])).toBe(-1)
    expect(lineNow(spot, [cue({ id: 'x', start: 14 })])).toBe(-1)
    expect(lineNow(spot, [])).toBe(-1)
  })
  it('knows a line it has already, and tells picked words apart from it', () => {
    expect(sameLine(spot, { ...spot, cueId: 'new', cueStart: 10.2 })).toBe(true)
    expect(sameLine(spot, { ...spot, cueId: 'new', cueStart: 40 })).toBe(false)
    expect(sameLine(spot, { ...spot, part: { range: { from: 0, to: 1 }, text: '雨が' } })).toBe(false)
    expect(sameLine(spot, { ...spot, mediaId: 'other' })).toBe(false)
  })
})

describe('with the graph and without it', () => {
  const line = loopedLines([looped(day(0)), cold(70, day(3))])[0]
  const at = line.cold!
  it('takes the last take before the check that was graded alike', () => {
    expect(withGraph(line, at, [take({ total: 88 }), take({ total: 91, createdAt: day(1) }), take({ total: 99, createdAt: day(4) })])?.score).toBe(91)
  })
  it('compares nothing that was measured in another way', () => {
    const others: Partial<TakeMeta>[] = [
      { alone: undefined }, { mode: 'karaoke' }, { rate: 0.8 }, { alone: { strictness: 0.8, song: false } }, { alone: { strictness: 0.5, song: true } },
      { cueText: '雨が' }, { cueStart: 10.4 }, { cueEnd: 12.6 }, { mediaId: 'other' }, { voice: { score: 1, height: 1, shift: 1, pace: 1 } },
    ]
    for (const o of others) expect(withGraph(line, at, [take(o)]), JSON.stringify(o)).toBeNull()
  })
  it('also knows the take from right after the loop', () => {
    const graph: Measure = { ...how, score: 84 }
    expect(withGraph(loopedLines([looped(day(0)), { line: 'a', graph, at: day(0) + 5 }, cold(70, day(3))])[0], at, [])?.score).toBe(84)
    expect(comparable(graph, { ...graph, score: 3 })).toBe(true)
  })
  it('calls a few points no difference', () => {
    expect(gap(84, 81)).toBe('About the same without it')
    expect(gap(84, 70)).toBe('14 points lower without it')
    expect(gap(70, 80)).toBe('10 points higher without it')
  })
  it('has no measure for a take that could not be graded', () => {
    const view = { cue: cue({}), rate: 1, alone: { strictness: 0.5, song: false }, result: { total: 0, problem: 'no-voice' } }
    expect(measureOf(view as never)).toBeNull()
    expect(measureOf({ ...view, result: { total: 77 } } as never)).toEqual({ ...how, score: 77 })
    expect(measureOf({ ...view, alone: undefined, result: { total: 77 } } as never)).toBeNull()
  })
})
