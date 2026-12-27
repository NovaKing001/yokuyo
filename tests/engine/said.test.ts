import { describe, expect, it } from 'vitest'
import { asSaid } from '../../src/engine/text/said'
import type { SaidMora } from '../../src/shared/types'
import { analyzeLine } from '../../src/engine/text/analyze'
import { textTools } from './helpers'

const analyze = async (s: string) => analyzeLine(s, await textTools())

const said = (s: string, accent: string): SaidMora[] => s.split(' ').map((kana, i) => ({ kana, high: accent[i] === 'H' }))
const show = (l: Awaited<ReturnType<typeof analyze>>) => l.tokens.filter((t) => t.moraCount).map((t) => `${t.surface}:${l.morae.slice(t.moraStart, t.moraStart + t.moraCount).map((m) => m.kana).join('')}`).join(' ')

describe('the reading of the synthetic voice', () => {
  it('keeps the spelling where the sound is the same, and takes the accents', async () => {
    const line = await analyze('今日はラーメンを食べます。')
    const got = asSaid(line, said('キョ オ ワ ラ ア メ ン オ タ ベ マ ス', 'HLLHLLLLLHHL'))
    expect(show(got)).toBe(show(line))
    expect(got.morae.map((m) => (m.high ? 'H' : 'L')).join('')).toBe('HLLHLLLLLHHL')
    expect(got.tokens[0].furigana).toEqual(line.tokens[0].furigana)
  })
  it('takes another reading of a word', async () => {
    const got = asSaid(await analyze('明日は休みです。'), said('ア ス ワ ヤ ス ミ デ ス', 'LHLLHHLL'))
    expect(show(got)).toBe('明日:あす は:わ 休み:やすみ です:です')
    expect(got.tokens[0]).toMatchObject({ reading: 'あす', furigana: [{ text: '明日', ruby: 'あす' }] })
    const long = asSaid(await analyze('私は行きます。'), said('ワ タ ク シ ワ イ キ マ ス', 'LHHHHLHHL'))
    expect(show(long)).toMatch(/^私:わたくし は:わ /)
  })
  it('never loses a mora, whatever comes in', async () => {
    for (const text of ['A4の紙を3枚ください。', '行って', '「えっ」と言った。']) {
      const s = said('ア イ ウ エ オ カ キ', 'LHHHHLL')
      const got = asSaid(await analyze(text), s)
      expect(got.morae.length).toBe(s.length)
      expect(got.tokens.reduce((n, t) => n + t.moraCount, 0)).toBe(s.length)
    }
  })
})
