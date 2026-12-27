import { describe, expect, it } from 'vitest'
import { grade, wav } from './helpers'

const text = (r: { notes: { text: string }[] }) => r.notes.map((n) => n.text).join(' ')

describe('scoreTake', () => {
  it('ignores how high the voice is', async () => {
    for (const f of ['ame_ref', 'ame_higher_voice', 'ame_lower_voice']) { const r = await grade('ame_ref', f); expect(r.grade, f).toBe('S'); expect(r.problem).toBeUndefined() }
  })
  it('keeps the melody and takes a little rhythm for another speed', async () => {
    for (const f of ['ame_slower', 'ame_faster']) { const r = await grade('ame_ref', f); expect(r.parts.melody).toBeGreaterThanOrEqual(88); expect(r.total).toBeGreaterThanOrEqual(85) }
    expect((await grade('ame_ref', 'ame_slower')).parts.rhythm).toBeLessThan(97)
  })
  it('hears a monotone and an upside-down melody', async () => {
    const flat = await grade('ame_ref', 'ame_flat'), inverted = await grade('ame_ref', 'ame_inverted')
    expect(flat.parts.melody).toBeGreaterThan(28); expect(flat.parts.melody).toBeLessThan(55)
    expect(inverted.parts.melody).toBeLessThan(30)
    expect(text(flat)).toContain('almost level')
    expect(text(inverted)).toContain('goes up where the original goes down')
  })
  it('does not reward another sentence', async () => {
    const r = await grade('ame_ref', 'other_sentence')
    expect(r.total).toBeLessThan(50); expect(r.grade).toBe('D')
  })
  it('names the problem when there is nothing to grade', async () => {
    expect((await grade('ame_ref', 'silence')).problem).toBe('too-quiet')
    expect((await grade('silence', 'ame_ref', { text: null })).problem).toBe('no-reference')
    expect((await grade('ame_ref', new Float32Array(48000).map((_, i) => 0.1 * (((i * 7919) % 1013) / 506 - 1)))).problem).toBe('no-voice')
    const loud = wav('tests/fixtures/ame_ref.wav').samples.map((v) => Math.max(-1, Math.min(1, v * 14)))
    expect((await grade('ame_ref', loud)).problem).toBe('clipped')
  })
  it('works with music behind the original', async () => {
    const r = await grade('ame_ref_with_music', 'ame_higher_voice')
    expect(['S', 'A']).toContain(r.grade)
    expect((await grade('ame_ref_with_music', 'ame_flat')).parts.melody).toBeLessThan(r.parts.melody - 30)
  })
  it('gives a good human-like attempt an A or B, and less for bigger errors', async () => {
    const [a, b, c] = [await grade('ame_ref', 'take_ame_wobble1.25'), await grade('ame_ref', 'take_ame_wobble3'), await grade('ame_ref', 'take_ame_wobble5')]
    expect(a.total).toBeGreaterThanOrEqual(75); expect(a.parts.melody).toBeGreaterThan(b.parts.melody); expect(b.parts.melody).toBeGreaterThan(c.parts.melody)
  })
  it('puts a wrong accent on the right word', async () => {
    const r = await grade('ame_ref', 'take_ame_candy')
    expect(r.total).toBeLessThan(88)
    const fix = r.notes.find((n) => n.severity === 'fix')!
    expect(fix.text).toMatch(/あめ/)
    expect(r.morae.slice(3).filter((m) => m.verdict === 'high' || m.verdict === 'low')).toHaveLength(0)
  })
  it('notices a missing end and names it', async () => {
    const r = await grade('ame_ref', 'take_ame_first_half')
    expect(r.total).toBeLessThan(65)
    expect(r.morae.slice(-4).every((m) => m.verdict === 'missed')).toBe(true)
    expect(r.morae.slice(0, 6).some((m) => m.verdict === 'missed')).toBe(false)
    expect(text(r)).toContain('stops before the end')
  })
  it('finds the speech in a late, noisy recording', async () => { expect((await grade('ame_ref', 'take_ame_late_noisy')).total).toBeGreaterThanOrEqual(82) })
  it('asks for a longer vowel', async () => { expect(text(await grade('other_sentence', 'take_kyo_short_vowel'))).toContain('long vowel in きょう') })
  it('stretches a slowed karaoke take back and respects latency', async () => {
    const r = await grade('ame_ref', 'take_ame_karaoke75', { takeOffset: 0.3, rate: 0.75 })
    expect(r.total).toBeGreaterThanOrEqual(90)
    const late = await grade('ame_ref', 'take_ame_karaoke75', { takeOffset: -0.3, rate: 0.75 })
    expect(text(late)).toContain('came in after'); expect(late.total).toBeLessThan(r.total)
    const fixed = await grade('ame_ref', 'take_ame_karaoke75', { takeOffset: -0.3, rate: 0.75, latencyMs: 600 })
    expect(fixed.total).toBe(r.total)
    const on = (p: { t: number; st: number | null }[]) => p.find((x) => x.st !== null)!.t
    expect(Math.abs(on(r.yours) - on(r.original))).toBeLessThan(0.08)
  })
  it('gets stricter with the setting', async () => {
    const [a, b, c] = [await grade('ame_ref', 'take_ame_wobble3', { strictness: 0 }), await grade('ame_ref', 'take_ame_wobble3'), await grade('ame_ref', 'take_ame_wobble3', { strictness: 1 })]
    expect(a.total).toBeGreaterThan(b.total); expect(b.total).toBeGreaterThan(c.total)
  })
  it('compares real notes in song mode, octaves aside', async () => {
    const same = await grade('ame_ref', 'ame_ref', { songMode: true }), off = await grade('ame_ref', 'ame_lower_voice', { songMode: true })
    expect(same.total).toBeGreaterThanOrEqual(97); expect(off.parts.melody).toBeLessThan(35)
    expect(text(off)).toMatch(/higher|lower/)
  })
  it('works without text and without samples of the original', async () => {
    const bare = await grade('ame_ref', 'ame_higher_voice', { text: null })
    expect(bare.total).toBeGreaterThanOrEqual(85); expect(bare.morae).toHaveLength(0)
    expect((await grade('ame_ref', 'ame_flat', { text: null })).parts.melody).toBeLessThan(55)
    expect((await grade('ame_ref', 'ame_higher_voice', { samples: false })).total).toBeGreaterThanOrEqual(85)
  })
  it('writes short plain notes', async () => {
    for (const f of ['ame_ref', 'ame_flat', 'take_ame_candy', 'take_ame_wobble5', 'take_ame_small_range']) {
      const { notes } = await grade('ame_ref', f)
      expect(notes.length).toBeGreaterThan(0); expect(notes.length).toBeLessThanOrEqual(4)
      for (const n of notes) { expect(n.text).not.toMatch(/[—!]|NaN|undefined|semitone/); expect(n.text.length).toBeLessThan(170) }
    }
  })
})
