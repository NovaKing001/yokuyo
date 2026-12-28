import { describe, expect, it } from 'vitest'
import type { LineText } from '../../src/shared/types'
import timings from '../fixtures/timings.json'
import { resample } from '../../src/engine/core/dsp'
import { analyzeLine } from '../../src/engine/text/analyze'
import { AME, cut, grade, join, silence, textTools, wav } from './helpers'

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
    for (const r of [flat, inverted]) expect(r.grade).toBe('D')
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

const samples = (f: string) => wav(`tests/fixtures/${f}.wav`).samples
/** The last `sec` of a recording's speech, broken off as a recording that starts in the middle of it has it. */
const tail = (f: string, sec: number) => { const x = samples(f); let end = x.length; while (Math.abs(x[end - 1]) < 0.01) end--; return x.slice(end - Math.round(sec * 16000), end) }

describe('speaking along', () => {
  const along = (take: Float32Array, reference = 'ame_ref') => grade(reference, take, { takeOffset: 0.4 })
  it('does not grade the end of the line before as this line', async () => {
    for (const sec of [0.3, 0.6, 0.9, 1.3]) {
      const r = await along(join(tail('other_sentence', sec), silence(2)))
      expect(r.problem, `${sec} s`).toBe('no-voice'); expect(r.total).toBe(0)
      expect((await along(join(tail('ame_ref', Math.min(sec, 0.9)), silence(2)), 'other_sentence')).problem).toBe('no-voice')
    }
  })
  it('grades the line itself after such an end, with and without a pause between them', async () => {
    for (const f of ['ame_lower_voice', 'ame_higher_voice', 'take_ame_wobble3']) {
      const clean = await along(samples(f))
      for (const sec of [0.3, 1.2]) for (const gap of [0, 0.3]) {
        const r = await along(join(tail('other_sentence', sec), silence(gap), cut(samples(f), 0.25)))
        expect(r.problem).toBeUndefined(); expect(r.total, `${f} ${sec} ${gap}`).toBeGreaterThanOrEqual(clean.total - 6)
        expect(Math.abs(r.morae[1].takeStart! - (sec + gap + timings.ame_ref.morae[1][0] - 0.25))).toBeLessThan(f === 'take_ame_wobble3' ? 0.35 : 0.06)
      }
    }
  })
  it('keeps the words of someone who starts early', async () => {
    for (const f of ['ame_ref', 'ame_higher_voice']) {
      const r = await along(cut(samples(f), 0.28))
      expect(r.total).toBeGreaterThanOrEqual(90); expect(r.morae.some((m) => m.verdict === 'missed')).toBe(false)
      // only the first phrase, then nothing: a poor take, but one of this line
      const half = await along(join(cut(samples(f), 0.28, 1.6), silence(1.5)))
      expect(half.problem).toBeUndefined(); expect(half.morae.slice(0, 8).filter((m) => m.verdict === 'missed')).toHaveLength(0)
    }
  })
  it('knows the original from loudspeakers from the voice of a learner', async () => {
    const original = join(silence(0.4), samples('ame_ref'), silence(0.4)), learner = join(silence(0.4), samples('ame_lower_voice'), silence(0.4))
    const quiet = original.map((v) => v * 0.05)
    // Heard at once, or later through a slow sound system
    for (const late of [0, 0.25]) { const r = await along(join(silence(late), quiet)); expect(r.problem, String(late)).toBe('only-original'); expect(r.total).toBe(0) }
    expect((await along(learner)).problem).toBeUndefined()
    const both = await along(learner.map((v, i) => v + (quiet[i] ?? 0)))
    expect(both.problem).toBeUndefined(); expect(both.total).toBeGreaterThanOrEqual(85)
    // Listen and repeat: nothing plays while the learner speaks, so there is nothing to suspect
    expect((await grade('ame_ref', original)).problem).toBeUndefined()
  })
  it('is not misled when the next line follows in the same recording', async () => {
    const r = await along(join(samples('ame_ref'), cut(samples('other_sentence'), 0.2, 2.2)))
    expect(r.total).toBeGreaterThanOrEqual(95)
  })
})

describe('where each kana is in the recording', () => {
  it('matches the known times, also in a slowed take', async () => {
    const known = timings.ame_ref.morae
    for (const [f, rate] of [['ame_ref', 1], ['ame_higher_voice', 1], ['take_ame_karaoke75', 0.75]] as const) {
      const { morae } = await grade('ame_ref', f, rate === 1 ? {} : { takeOffset: 0.3, rate })
      expect(morae).toHaveLength(known.length)
      const shift = rate === 1 ? 0 : morae[1].takeStart! - known[1][0] / rate
      morae.forEach((m, i) => {
        expect(m.takeEnd!).toBeGreaterThan(m.takeStart!)
        if (i) expect(m.takeStart!).toBeGreaterThanOrEqual(morae[i - 1].takeEnd! - 1e-6)
        expect(Math.abs(m.takeStart! - shift - known[i][0] / rate), `${f} ${i}`).toBeLessThan(0.13)
      })
    }
  })
  it('leaves out what was not said', async () => {
    const { morae } = await grade('ame_ref', 'take_ame_first_half')
    for (const m of morae) expect(m.takeStart === undefined, `${m.index}`).toBe(m.verdict === 'missed')
  })
})

describe('a line that ends in the middle of a kana', () => {
  it('does not call that kana missed when it was said', async () => {
    const { morae } = timings.ame_ref
    for (const [text, last] of [['雨が降っているから、傘を持って', 15], ['雨が降っている', 7], [AME, 19]] as const) for (const part of [0.036, 0.044, 0.05, 0.056]) for (const f of ['ame_ref', 'ame_higher_voice', 'take_ame_wobble1.25'])
      expect((await grade('ame_ref', f, { text, end: morae[last][0] + part })).morae.at(-1)!.verdict, `${text} ${part} ${f}`).not.toBe('missed')
    expect((await grade('ame_ref', 'take_ame_first_half', { end: morae[19][0] + 0.044 })).morae.at(-1)!.verdict).toBe('missed')
  })
})

describe('sounds without a pitch of their own', () => {
  it('judges a whispered kana by its sound instead of leaving it out', async () => {
    const r = await grade('ame_ref', 'ame_ref'), soft = r.morae.filter((m) => m.deltaSt === undefined)
    expect(soft.length).toBeGreaterThan(0)
    for (const m of soft) { expect(m.noPitch).toBeDefined(); expect(m.verdict).not.toBe('unscored'); expect(m.score).toBeGreaterThan(45) }
  })
  it('does not call a kana missed when a voice is plainly there', async () => {
    // The first kana replaced by a buzz of the same length
    const x = samples('ame_ref'), [a, b] = timings.ame_ref.morae[0], hum = Float32Array.from({ length: Math.round((b - a) * 16000) }, (_, i) => { let v = 0; for (let k = 1; k < 9; k++) v += Math.sin((2 * Math.PI * 150 * k * i) / 16000) / k ** 1.5; return 0.1 * v })
    const r = await grade('ame_ref', join(silence(0.4), hum, x.subarray(Math.round(b * 16000))))
    expect(r.morae[0].verdict).not.toBe('missed'); expect(r.morae[0].takeStart!).toBeLessThan(0.5)
  })
})
describe('one or a few words of a line', () => {
  /** Tokens a..b of a line as a line of their own, as the studio makes them. */
  const words = (l: LineText, a: number, b: number): LineText => {
    const tokens = l.tokens.slice(a, b + 1), from = tokens[0].moraStart, n = tokens.reduce((s, t) => s + t.moraCount, 0)
    return { text: tokens.map((t) => t.surface).join(''), tokens: tokens.map((t) => ({ ...t, moraStart: t.moraStart - from })), morae: l.morae.slice(from, from + n).map((m) => ({ ...m, tokenIndex: m.tokenIndex - a })) }
  }
  const setup = async (key: 'ame_ref' | 'other_sentence', a: number, b = a) => {
    const whole = analyzeLine(timings[key].text, await textTools()), line = words(whole, a, b), at = whole.tokens[a].moraStart
    const start = timings[key].morae[at][0], end = timings[key].morae[at + line.morae.length - 1][1]
    return { line, start, end, said: (f: string) => join(silence(0.5), cut(samples(f), start, end), silence(0.6)), go: (take: Float32Array) => grade(key, take, { line, start: Math.max(0, start - 0.04), end: end + 0.04 }) }
  }
  it('grades every single word, down to one kana, fairly and in fitting terms', async () => {
    for (const key of ['ame_ref', 'other_sentence'] as const) {
      const whole = analyzeLine(timings[key].text, await textTools())
      for (const [i, t] of whole.tokens.entries()) if (t.moraCount) {
        const w = await setup(key, i), r = await w.go(w.said(key))
        expect(r.problem, t.surface).toBeUndefined(); expect(r.total, t.surface).toBeGreaterThanOrEqual(85)
        expect(r.morae.map((m) => m.verdict), t.surface).not.toContain('missed')
        expect(r.morae[0].takeStart!).toBeGreaterThan(0.4); expect(r.morae.at(-1)!.takeEnd!).toBeLessThan(0.5 + w.end - w.start + 0.1)
        for (const n of r.notes) expect(n.text).not.toMatch(/ line|words around|NaN|undefined/)
      }
    }
  })
  it('still hears the melody and other words', async () => {
    const ameGa = await setup('ame_ref', 0, 1), good = await ameGa.go(ameGa.said('ame_higher_voice'))
    expect(good.total).toBeGreaterThanOrEqual(90)
    expect((await ameGa.go(ameGa.said('ame_flat'))).parts.melody).toBeLessThan(good.parts.melody - 30)
    expect((await ameGa.go(ameGa.said('ame_inverted'))).parts.melody).toBeLessThan(good.parts.melody - 40)
    const mizu = await setup('other_sentence', 6), kasa = await setup('ame_ref', 7)
    expect((await ameGa.go(kasa.said('ame_ref'))).total).toBeLessThan(55); expect((await mizu.go(kasa.said('ame_ref'))).total).toBeLessThan(55)
    expect((await mizu.go(silence(1.5))).problem).toBe('too-quiet')
  })
  it('does not let the fit skip the kana that was said wrong', async () => {
    // The first kana replaced by another sound of the same speaker, 10 semitones down: badly matched, but clearly voiced.
    const x = samples('other_sentence'), kana = timings.other_sentence.morae
    for (const [token, first, other] of [[2, 3, 1], [3, 6, 17]] as const) {
      const w = await setup('other_sentence', token), low = resample(cut(x, kana[other][0], kana[other][1]), 16000 * 0.55, 16000)
      expect(kana[first][0]).toBe(w.start)
      const r = await w.go(join(silence(0.5), low, cut(x, kana[first][1], w.end), silence(0.6)))
      expect(r.parts.melody, w.line.text).toBeLessThan(60)
      expect(r.morae[0].deltaSt!, w.line.text).toBeLessThan(-1); expect(r.morae[2].deltaSt!, w.line.text).toBeGreaterThan(1)
    }
  })
  it('shows real semitones, shared between two kana that are apart', async () => {
    // い lowered by 12 * log2(0.6) = -8.8 semitones, き as it was
    const w = await setup('ame_ref', 11), x = samples('ame_ref'), split = timings.ame_ref.morae[17][0]
    expect(w.line.morae).toHaveLength(2)
    const r = await w.go(join(silence(0.5), resample(cut(x, w.start, split), 16000 * 0.6, 16000), cut(x, split, w.end), silence(0.6))), [a, b] = r.morae.map((m) => m.deltaSt!)
    expect(a).toBeLessThan(-2); expect(b).toBeGreaterThan(2); expect(Math.abs(b - a - 8.8)).toBeLessThan(1.5)
    expect(r.parts.melody).toBeLessThan(40)
  })
})
