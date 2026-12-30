import { describe, expect, it } from 'vitest'
import type { Cue, WatchPlay } from '../../src/shared/types'
import { nextMove, stopAfter, textDuring } from '../../src/renderer/src/lib/lineTimes'
import { Holds, PLAY, playOf, playWay, wayOf } from '../../src/renderer/src/watch/play'
import { stopsFor } from '../../src/renderer/src/lib/knownStop'
import { furiganaOf } from '../../src/renderer/src/popup/word'

const cue = (id: string, start: number, end: number, text = id): Cue => ({ id, start, end, text })
const cues = [cue('a', 1, 2), cue('b', 2.05, 4), cue('c', 10, 12)]
/** Plays from one moment to another in steps, as the player does, and says when it stopped or jumped. */
function run(play: WatchPlay, from: number, to: number, stopped: string | null = null) {
  for (let before = from, t = from + 0.04; t <= to; before = t, t += 0.04) { const m = nextMove(play, cues, t, before, stopped); if (m) return { ...m, t: +t.toFixed(2) } }
  return null
}

describe('stopping after each line', () => {
  it('leaves a breath, but nothing of the next line', () => {
    expect(stopAfter(cues, 0)).toBeCloseTo(1.98)
    expect(stopAfter(cues, 1)).toBeCloseTo(4.15)
  })
  it('stops once at every line and goes on when asked', () => {
    expect(run('pause', 0, 9)).toMatchObject({ pause: 0 })
    expect(run('pause', 2, 9, 'a')).toMatchObject({ pause: 1 })
    expect(run('pause', 4.14, 9, 'b')).toBeNull()
  })
  it('does not stop when somebody jumped over the end', () => { expect(nextMove('pause', cues, 9, 3, null)).toBeNull() })
})
describe('skipping the gaps', () => {
  it('jumps to just before the next line, and only over long silence', () => {
    const jump = run('skip', 2.1, 9)
    expect(jump).toMatchObject({ seek: 9.5 })
    expect(jump!.t).toBeGreaterThan(4.4)
    expect(run('skip', 0, 4)).toBeNull()
    expect(run('skip', 9.5, 14)).toBeNull()
  })
  it('leaves other ways of playing alone', () => { expect(run('through', 0, 14)).toBeNull() })
})
describe('the translation of a line', () => {
  it('is what is said at the same time', () => {
    const en = [cue('1', 0.9, 2.1, 'Good\nmorning.'), cue('2', 2.1, 4, 'Nice day.'), cue('3', 9, 12, 'Bye.')]
    expect(cues.map((c) => textDuring(en, c))).toEqual(['Good morning.', 'Nice day.', 'Bye.'])
  })
})
describe('furigana in Anki’s way', () => {
  it('stands only at the kanji', () => {
    const f = (word: string, kana: string) => furiganaOf({ word, kana })
    expect([f('食べる', 'たべる'), f('お茶', 'おちゃ'), f('天気', 'てんき'), f('これ', 'これ'), f('コーヒー', 'こーひー')]).toEqual(['食[た]べる', 'お 茶[ちゃ]', '天気[てんき]', 'これ', 'コーヒー'])
  })
})

describe('what keeps the video waiting', () => {
  it('goes on when the last one lets go', () => {
    const h = new Holds()
    expect(h.add('hover', true)).toBe(true)
    expect(h.add('popup', false)).toBe(false)
    expect(h.drop('hover')).toBe(false)
    expect(h.drop('popup')).toBe(true)
  })
  it('leaves a video alone that was stopped by hand', () => {
    const h = new Holds()
    h.add('hover', false)
    expect(h.drop('hover')).toBe(false)
    h.add('hover', true); h.clear()
    expect(h.drop('hover')).toBe(false)
  })
})

describe('stopping after chosen lines', () => {
  const go = (play: WatchPlay, from: number, to: number, stopped: string | null, only: string[]) => {
    for (let before = from, t = from + 0.04; t <= to; before = t, t += 0.04) { const m = nextMove(play, cues, t, before, stopped, (c) => only.includes(c.id)); if (m) return m }
    return null
  }
  it('stops only after those, in every way to play', () => {
    expect(go('through', 0, 12.5, null, ['b'])).toEqual({ pause: 1 })
    expect(go('through', 0, 12.5, null, [])).toBeNull()
    expect(go('pause', 0, 3, null, [])).toEqual({ pause: 0 })
    expect(go('skip', 2.2, 9, null, ['b'])).toEqual({ pause: 1 })
    expect(go('skip', 4.1, 9, 'b', ['b'])).toEqual({ seek: 9.5 })
  })
  it('knows i+1 from any number', () => {
    expect([0, 1, 2, 3].map((n) => stopsFor(n, 1))).toEqual([false, true, false, false])
    expect([0, 1, 2, 3].map((n) => stopsFor(n, 2))).toEqual([false, true, true, false])
    expect([0, 1, 9].map((n) => stopsFor(n, 0))).toEqual([false, true, true])
  })
})

it('stops before the next line shows, also when one follows the other at once or begins before the end', () => {
  for (const start of [2, 1.9]) {
    const close = [cue('a', 1, 2), cue('b', start, 4)]
    const m = (() => { for (let before = 1.2, t = 1.24; t < 3; before = t, t += 0.04) { const x = nextMove('pause', close, t, before, null); if (x) return { ...x, t } } })()
    expect(m).toMatchObject({ pause: 0 })
    expect(m!.t + 0.03).toBeLessThan(start)
    // going to the next line doesn't stop at once
    expect(nextMove('pause', close, start - 0.01, start - 0.05, null)).toBeNull()
  }
  // two at once are one
  expect(nextMove('pause', [cue('a', 1, 2), cue('b', 1, 3)], 2.01, 1.97, null)).toBeNull()
})

it('has the pause for certain words as one of the ways to play', () => {
  for (const { value } of PLAY) expect(wayOf(playWay(value))).toBe(value)
  // with the gaps skipped too it is still that one
  expect(wayOf({ watchStop: true, watchPlay: 'skip' })).toBe('words')
  // set by an earlier version: only the chosen lines pause
  expect(playOf({ watchStop: true, watchPlay: 'pause' })).toBe('through')
  expect(playOf({ watchStop: false, watchPlay: 'pause' })).toBe('pause')
})
