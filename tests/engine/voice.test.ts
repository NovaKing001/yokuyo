import { describe, expect, it } from 'vitest'
import { shiftPitch, wantedPitch } from '../../src/engine/core/correct'
import { hzToSt, median, SR } from '../../src/engine/core/dsp'
import { joinProfiles, octaveShift, speakingTime, voiceProfile } from '../../src/engine/core/voice'
import { grade, trackOf, wav } from './helpers'

const real = { shift: 0 }

describe('emulating a speaker', () => {
  it('says nothing about the voice, and grades as before, when it is off', async () => {
    const r = await grade('ame_ref', 'ame_lower_voice')
    expect(r.voice).toBeUndefined()
    expect(r.total).toBeGreaterThan(94)
  })
  it('finds nothing to change in the speaker themselves', async () => {
    const { voice, total } = await grade('ame_ref', 'ame_ref', { emulate: real })
    expect(voice).toMatchObject({ score: 100, height: 0, shift: 0, range: 1, pace: 1 })
    expect(total).toBe(100)
  })
  it('measures how much lower or higher a voice is, and leaves the melody alone', async () => {
    const plain = await grade('ame_ref', 'ame_lower_voice')
    const low = await grade('ame_ref', 'ame_lower_voice', { emulate: real }), high = await grade('ame_ref', 'ame_higher_voice', { emulate: real })
    expect(low.voice!.height).toBeCloseTo(-6, 0)
    expect(high.voice!.height).toBeCloseTo(7, 0)
    expect(low.parts).toEqual(plain.parts)
    expect(low.morae).toEqual(plain.morae)
    expect(low.total).toBeLessThan(plain.total - 8)
    expect(low.notes.map((n) => n.text).join()).toContain('6 semitones too low')
    expect(high.notes.map((n) => n.text).join()).toContain('7 semitones too high')
  })
  it('draws your curve at its real height', async () => {
    const mid = (p: { st: number | null }[]) => { const v = p.flatMap((x) => (x.st === null ? [] : [x.st])).sort((a, b) => a - b); return v[v.length >> 1] }
    const low = await grade('ame_ref', 'ame_lower_voice', { emulate: real })
    expect(mid(low.yoursAligned) - mid(low.original)).toBeCloseTo(-6, 0)
  })
  it('lets a voice stay an octave away', async () => {
    const r = await grade('ame_ref', 'ame_lower_voice', { emulate: { shift: -12 } })
    expect(r.voice!.height).toBeCloseTo(6, 0)
    expect(r.voice!.shift).toBe(-12)
  })
  it('notices a narrow voice and another pace', async () => {
    const small = await grade('ame_ref', 'take_ame_small_range', { emulate: real }), quick = await grade('ame_ref', 'ame_faster', { emulate: real }), slow = await grade('ame_ref', 'ame_slower', { emulate: real })
    expect(small.voice!.range).toBeLessThan(0.5)
    expect(quick.voice!.pace).toBeGreaterThan(1.04)
    expect(slow.voice!.pace).toBeLessThan(0.96)
  })
  it('never raises a grade', async () => {
    for (const t of ['other_sentence', 'ame_inverted', 'ame_flat', 'ame_faster']) expect((await grade('ame_ref', t, { emulate: { shift: 'auto' } })).total).toBeLessThanOrEqual((await grade('ame_ref', t)).total)
  })
  it('stays out of song mode', async () => {
    expect((await grade('ame_ref', 'ame_lower_voice', { emulate: real, songMode: true })).voice).toBeUndefined()
  })
  it('brings your own voice to the height of the speaker', async () => {
    const { samples: x } = wav('tests/fixtures/ame_lower_voice.wav'), track = await trackOf(x), r = await grade('ame_ref', 'ame_lower_voice', { emulate: real })
    const places = r.morae.flatMap((m): [number, number][] => (m.takeStart === undefined ? [] : [[m.takeStart, m.takeStart]]))
    const y = shiftPitch(x, SR, track, wantedPitch(track, { original: r.original, places, middleHz: r.voice!.targetHz })!)
    const middle = (hz: Float32Array) => median(hz.filter((v) => v > 0)), target = r.voice!.targetHz, before = middle(track.hz), after = middle((await trackOf(y)).hz)
    expect(Math.abs(hzToSt(before) - hzToSt(target))).toBeGreaterThan(5)
    expect(Math.abs(hzToSt(after) - hzToSt(target))).toBeLessThan(1.5)
  })
})

describe('the height to aim for', () => {
  it('is the real one when it is within reach, else whole octaves away', () => {
    expect([0, 5, -7].map(octaveShift)).toEqual([0, 0, 0])
    expect([-8, -11, -14, 9, -26].map(octaveShift)).toEqual([-12, -12, -12, 12, -24])
  })
})

describe('voice profiles', () => {
  it('describe the voice in a recording', async () => {
    const x = wav('tests/fixtures/ame_ref.wav').samples, sec = x.length / 16000
    const t = await trackOf(x), low = await trackOf(wav('tests/fixtures/ame_lower_voice.wav').samples)
    const p = voiceProfile(t, [{ start: 0, end: sec }], [19])!, q = voiceProfile(low, [])!
    expect(hzToSt(q.hz) - hzToSt(p.hz)).toBeCloseTo(-6, 0)
    expect(q.range).toBeCloseTo(p.range, 0)
    expect(p.pace).toBeGreaterThan(4)
    expect(p.pace).toBeLessThan(12)
    expect(speakingTime(t, 0, sec)).toBeLessThanOrEqual(sec)
  })
  it('need a voice', async () => {
    expect(voiceProfile(await trackOf(wav('tests/fixtures/silence.wav').samples), [])).toBeNull()
  })
  it('are joined by how much was said', () => {
    const j = joinProfiles([{ hz: 200, range: 8, pace: 8, voiced: 60 }, { hz: 220, range: 10, voiced: 20 }])!
    expect(j.hz).toBeGreaterThan(200)
    expect(j.hz).toBeLessThan(210)
    expect(j).toMatchObject({ range: 8.5, pace: 8, voiced: 80 })
    expect(joinProfiles([])).toBeNull()
  })
})
