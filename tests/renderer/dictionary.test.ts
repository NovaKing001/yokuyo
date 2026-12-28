import { describe, expect, it } from 'vitest'
import type { DictWord, LineText, ReviewEntry, SavedPlace, TextToken } from '@shared/types'
import { cardOfWord, describeAccent, lookable, wordIpa, wordPattern } from '@/dictionary/words'
import { savedPlaces, standings, today, withSaved, type Word } from '@/lib/review'
import { accentText } from '@/speakers/AccentPanel'

const word = (word: string, kana: string, accent: number, kind: DictWord['kind'] = 'n'): DictWord => ({ word, kana, morae: [...kana], accents: [accent], kind })
const line = (...tokens: [string, string][]): LineText => {
  let at = 0
  return { text: tokens.map((t) => t[0]).join(''), morae: [], tokens: tokens.map(([surface, pos]): TextToken => { const moraCount = pos === '記号' ? 0 : surface.length; at += moraCount; return { surface, reading: surface, furigana: [], pos, moraStart: at - moraCount, moraCount } }) }
}

describe('a word of the dictionary', () => {
  it('has its pattern in words', () => {
    expect([word('端', 'はし', 0), word('箸', 'はし', 1), word('橋', 'はし', 2), word('心', 'こころ', 2)].map((w) => wordPattern(w))).toEqual(['heiban', 'atamadaka', 'odaka', 'nakadaka'])
    expect(describeAccent(word('箸', 'はし', 1))).toBe('Falls after は.')
    expect(describeAccent(word('橋', 'はし', 2))).toContain('falls only on what follows')
    expect(describeAccent(word('日', 'ひ', 0))).toContain('Low')
  })
  it('keeps the う of a verb apart in IPA', () => {
    expect(wordIpa(word('思う', 'おもう', 2, 'v'))).toBe('omoɯ')
    expect(wordIpa(word('芋', 'おもう', 2))).toBe('omoː')
  })
  it('is saved with が when it is a noun', () => {
    expect(cardOfWord(word('橋', 'はし', 2))).toBe('橋が|はしが')
    expect(cardOfWord(word('食べる', 'たべる', 2, 'v'))).toBe('食べる|たべる')
  })
  it('is found from a particle or an ending', () => {
    const text = line(['みず', '名詞'], ['を', '助詞'], ['。', '記号'], ['ね', '助詞'])
    expect(lookable(text, { from: 0, to: 1 })).toEqual([0])
    expect(lookable(text, { from: 1, to: 1 })).toEqual([0])
    expect(lookable(text, { from: 3, to: 3 })).toEqual([3])
  })
})

describe('saved words in the review', () => {
  const NOW = new Date(2026, 11, 28, 12).getTime()
  const add: SavedPlace = { mediaId: 'm', cueId: 'c', cueText: '橋が', cueStart: 0, cueEnd: 1, range: { from: 0, to: 1 } }
  const saved = (card: string, at = NOW): ReviewEntry => ({ card, add, at })
  const here = () => true
  it('are there at once, and leave again', () => {
    const log = [saved('橋が|はしが')]
    const words = withSaved(new Map(), log, here)
    expect(words.get('橋が|はしが')).toMatchObject({ surface: '橋が', reading: 'はしが', saved: true, unsaid: true, range: { from: 0, to: 1 } })
    expect(today(words, log, NOW)).toHaveLength(1)
    const gone = [...log, { card: '橋が|はしが', drop: true as const, at: NOW + 1 }]
    expect(savedPlaces(gone).size).toBe(0)
    expect(today(withSaved(new Map(), gone, here), gone, NOW)).toHaveLength(0)
    const back = [...gone, saved('橋が|はしが', NOW + 2)]
    expect(today(withSaved(new Map(), back, here), back, NOW)).toHaveLength(1)
  })
  it('come back on the usual days once they were said', () => {
    const log: ReviewEntry[] = [saved('a|a'), { card: 'a|a', score: 95, at: NOW + 1000 }]
    expect(standings(log).get('a|a')!.step).toBe(1)
    expect(today(withSaved(new Map(), log, here), log, NOW + 2000)).toHaveLength(0)
    expect(today(withSaved(new Map(), log, here), log, NOW + 86_400_000)).toHaveLength(1)
  })
  it('do not take the place of new weak words, and go with their recording', () => {
    const log = Array.from({ length: 8 }, (_, i) => saved(`s${i}|s`))
    const weak = new Map(Array.from({ length: 9 }, (_, i): [string, Word] => [`w${i}|w`, { card: `w${i}|w`, surface: 'w', reading: 'w', score: 40, range: { from: 0, to: 0 }, take: { ...add, createdAt: NOW } }]))
    expect(today(withSaved(weak, log, here), log, NOW).filter((d) => !d.word.saved)).toHaveLength(5)
    expect(withSaved(new Map(), log, () => false).size).toBe(0)
  })
})

it('the accent check says what it is not sure of', () => {
  const none = { likely: false, lines: 0, found: [] }
  const kansai = { likely: true, lines: 9, found: ['へん', 'ねん', 'あかん'] }
  expect(accentText({ verdict: 'few', words: 1, kansai: none }).text).toContain('Only 1 word could')
  expect(accentText({ verdict: 'other', words: 60, kansai: none }).title).not.toContain('Kansai')
  expect(accentText({ verdict: 'other', words: 60, kansai }).title).toBe('Possibly Kansai')
  expect(accentText({ verdict: 'tokyo', words: 60, kansai }).title).toBe('Kansai words, Tokyo pitch')
})
