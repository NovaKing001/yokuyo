import { describe, expect, it } from 'vitest'
import type { LineText } from '@shared/types'
import { checkAccent, heardWords, kansaiWords, type SpokenLine } from '@engine/core/accentcheck'

/** a noun of two kana that falls after the first, and が */
const line = (heights: number[], surface = '箸', before: LineText['tokens'] = []): SpokenLine => {
  const at = before.reduce((n, t) => n + t.moraCount, 0)
  const token = (s: string, pos: string, moraStart: number, moraCount: number, accent?: number) => ({ surface: s, reading: s, furigana: [], pos, moraStart, moraCount, accent })
  return { mediaId: 'm', start: 3, heights, text: { text: `${surface}が`, morae: [], tokens: [...before, token(surface, '名詞', at, 2, 1), token('が', '助詞', at + 2, 1)] } }
}
const tokyo = [1.5, 1.5, -3]
const osaka = [-2, 2, -1]
const many = (n: number, h: number[]) => Array.from({ length: n }, (_, i) => line(h, `語${i % 10}`))

describe('accent check', () => {
  it('tells a Tokyo melody from an Osaka one', () => {
    expect(heardWords(many(3, tokyo))[0].lean).toBeGreaterThan(0)
    expect(checkAccent(many(50, tokyo), ['箸が']).verdict).toBe('tokyo')
    const other = checkAccent(many(50, osaka), ['箸が'])
    expect(other.verdict).toBe('other')
    expect(other.strayed.every((w) => w.lean < 0 && w.start === 3)).toBe(true)
    expect(new Set(other.strayed.map((w) => w.surface)).size).toBe(other.strayed.length)
    expect(heardWords(many(3, osaka))[0].lean).toBeLessThan(0)
  })
  it('gives no answer from too few words, or from a mix', () => {
    expect(checkAccent(many(39, tokyo), []).verdict).toBe('few')
    expect(checkAccent([], []).verdict).toBe('few')
  })
  it('leaves out compounds, missing pitch, octave slips and flat voices', () => {
    expect(heardWords([line([1, 1.5, 1.5, -3], '箸', [{ surface: '石', reading: 'い', furigana: [], pos: '名詞', moraStart: 0, moraCount: 1 }]), line(tokyo)])).toHaveLength(1)
    expect(heardWords([line([1, NaN, -3]), line([1, 1, -14]), line(tokyo)])).toHaveLength(1)
    expect(heardWords(many(5, [0, 0, 0]))).toHaveLength(0)
  })
  it('knows Kansai by its words, and does not fall for lookalikes', () => {
    const kansai = ['何してんねん', 'それはあかん', 'ほんまに好きやで', '全然わからへん', 'ちゃうねん', '行こう']
    expect(kansaiWords(kansai)).toMatchObject({ likely: true, lines: 5 })
    expect(kansaiWords(['この辺が変だ', 'たいへんですね', '三年ねんね', '食べちゃうよ', 'なにかへんなひと', 'いやでも', 'なんかへんだ', '来ちゃうね']).lines).toBe(0)
    expect(kansaiWords([...kansai, ...Array<string>(200).fill('そうです')]).likely).toBe(false)
  })
})
