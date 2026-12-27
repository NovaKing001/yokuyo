import { describe, expect, it, vi } from 'vitest'
import type { LivePitchFrame } from '../../src/shared/types'
import timings from '../fixtures/timings.json'
import { LIVE_HOP, LIVE_WINDOW, LiveTracker } from '../../src/engine/core/live'
import { toSemitones } from '../../src/engine/core/track'
import { LiveJudge, type LiveMark } from '../../src/renderer/src/lib/karaoke'
import { revive } from '../../src/renderer/src/lib/geometry'
import { beatsBetween, beatsOf, playTick, TICK } from '../../src/renderer/src/lib/metronome'
import { grade, join, silence, trackOf, wav } from '../engine/helpers'

const SR = 16000
const morae = (timings.ame_ref.morae as [number, number][]).map(([start, end]) => ({ start, end }))
const line = (async () => {
  const x = wav('tests/fixtures/ame_ref.wav').samples
  return { id: 'ame', points: toSemitones(await trackOf(x), 0, x.length / SR).points, timings: morae }
})()

/** Speaks a recording to the judge the way the microphone does, frame by frame. */
async function speak(x: Float32Array, o: { centreHz?: number; known?: boolean; late?: number; song?: boolean } = {}) {
  const judge = new LiveJudge(), tracker = new LiveTracker(), raw: LivePitchFrame[] = [], live: { t: number; hz: number; loud?: boolean }[] = []
  const l = await line, y = join(o.late ? silence(o.late) : new Float32Array(0), x, silence(0.6))
  const seen: (LiveMark | undefined)[][] = []
  for (let end = LIVE_WINDOW; end <= y.length; end += LIVE_HOP) {
    const f = { t: (end - LIVE_WINDOW / 2) / SR, ...tracker.frame(y.subarray(end - LIVE_WINDOW, end)) }
    raw.push(f)
    for (const g of revive(raw)) live[raw.indexOf(g)].hz = g.hz
    live.push({ t: f.t, hz: f.hz, loud: f.rmsDb > -50 })
    if (live.length % 4 === 0) { judge.update(l, { frames: live, now: f.t, centreHz: o.centreHz ?? 180, known: o.known ?? false }, { strictness: 0.5 }); seen.push([...(judge.marks('ame') ?? [])]) }
  }
  return { marks: judge.marks('ame')!, tally: judge.tally, seen, judge }
}
const fixture = (f: string) => wav(`tests/fixtures/${f}.wav`).samples
const count = (m: (LiveMark | undefined)[], v: string) => m.filter((x) => x?.verdict === v).length

describe('live feedback', () => {
  it('follows the shape, whatever the height of the voice', async () => {
    for (const f of ['ame_ref', 'ame_higher_voice', 'ame_lower_voice']) for (const known of [true, false]) {
      // `known` with 180 Hz: a remembered voice that is far from the one speaking now
      const { marks, tally } = await speak(fixture(f), { known })
      expect(count(marks, 'on'), f).toBeGreaterThanOrEqual(14)
      expect(count(marks, 'missed'), f).toBe(0)
      if (!known) { expect(count(marks, 'high') + count(marks, 'low'), f).toBe(0); expect(tally.score, f).toBeGreaterThan(85); expect(tally.best).toBe(tally.judged) }
    }
  })
  it('allows for a voice that trails the original', async () => {
    for (const late of [0.1, 0.2, 0.3]) expect((await speak(fixture('ame_lower_voice'), { late })).tally.score, String(late)).toBeGreaterThan(85)
  })
  it('gives a level or upside-down melody a low score, like the full grade', async () => {
    for (const f of ['ame_flat', 'ame_inverted']) expect((await speak(fixture(f))).tally.score, f).toBeLessThan(45)
    const { marks } = await speak(fixture('ame_inverted'))
    expect(count(marks, 'high') + count(marks, 'low')).toBeGreaterThanOrEqual(6)
  })
  it('marks what was left out, but only once the line was begun', async () => {
    const { marks } = await speak(fixture('take_ame_first_half'))
    expect(count(marks.slice(0, 9), 'missed')).toBe(0)
    expect(count(marks.slice(9), 'missed')).toBeGreaterThanOrEqual(3)
    const none = await speak(silence(3.5))
    expect(none.tally.judged).toBe(0)
    expect(none.marks.every((m) => !m)).toBe(true)
  })
  it('says it while the line is still going on', async () => {
    const { seen } = await speak(fixture('ame_ref'))
    // The kana that ends at 1.535 s has its mark 0.2 s later.
    expect(seen[Math.floor((1.735 - 0.02) / 0.04)][8]?.final).toBe(true)
  })
  it('compares notes in song mode, in any octave', async () => {
    const l = await line, centre = toSemitones(await trackOf(fixture('ame_ref')), 0, 9).centreHz
    const sing = (shift: number) => {
      const judge = new LiveJudge(), frames = l.points.map((p) => ({ t: p.t, hz: p.st === null ? 0 : centre * 2 ** ((p.st + shift) / 12) }))
      for (let n = 20; n <= frames.length; n += 3) judge.update(l, { frames: frames.slice(0, n), now: frames[n - 1].t, centreHz: 180, known: false }, { strictness: 0.5, songCentreHz: centre })
      return judge.tally
    }
    expect(sing(-12).score).toBeGreaterThan(90)
    expect(sing(-5).score).toBeLessThan(40)
  })
})

describe('metronome', () => {
  it('beats on each kana, or evenly', () => {
    expect(beatsOf(morae, 'kana').map((b) => b.t)).toEqual(morae.map((m) => m.start))
    const even = beatsOf(morae, 'steady'), steps = even.slice(1).map((b, i) => b.t - even[i].t)
    expect(even[0]).toEqual({ t: morae[0].start, first: true })
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-9)
    expect(steps[0]).toBeGreaterThan(0.1); expect(steps[0]).toBeLessThan(0.15)
    expect(even[even.length - 1].t).toBeLessThan(morae[morae.length - 1].end)
    expect(beatsOf([], 'steady')).toEqual([])
    expect(beatsOf([{ start: 1, end: 1.2 }], 'steady')).toEqual([{ t: 1, first: true }])
  })
  it('sends each beat out once', () => {
    const beats = beatsOf(morae, 'kana')
    let after = 0, n = 0
    for (let t = 0; t < 4; t += 0.031) { n += beatsBetween(beats, after, t).length; after = t }
    expect(n).toBe(beats.length)
  })
  it('does not change the grade or the live pitch when the microphone hears it', async () => {
    const take = fixture('take_ame_wobble3'), x = take.slice()
    for (const b of beatsOf(morae, 'kana')) for (let i = 0; i < TICK.sec * SR; i++) {
      const at = Math.round(b.t * SR) + i, t = i / SR
      x[at] += 0.05 * Math.min(1, t / 0.001) * Math.exp((-6 * t) / TICK.sec) * Math.sin(2 * Math.PI * (b.first ? TICK.first : TICK.other) * t)
    }
    const [plain, ticked] = [await grade('ame_ref', take), await grade('ame_ref', x)]
    expect(Math.abs(plain.total - ticked.total)).toBeLessThanOrEqual(4)
    expect(Math.abs((await speak(take)).tally.score - (await speak(x)).tally.score)).toBeLessThan(8)
  })
  it('makes the first kana of a line stand out', () => {
    const node = () => ({ connect: vi.fn((x: unknown) => x), start: vi.fn(), stop: vi.fn(), frequency: { value: 0 }, gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } })
    const osc = node(), gain = node()
    playTick({ createOscillator: () => osc, createGain: () => gain } as unknown as BaseAudioContext, {} as AudioNode, 2, true, 0.5)
    expect(osc.frequency.value).toBe(TICK.first)
    expect(osc.start).toHaveBeenCalledWith(2)
  })
})
