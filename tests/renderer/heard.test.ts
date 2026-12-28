import { describe, expect, it } from 'vitest'
import type { LineText } from '../../src/shared/types'
import { splitMorae } from '../../src/renderer/src/lib/kana'
import { OTHER_WORDS, compareHeard, otherReadings, sounds } from '../../src/renderer/src/lib/heard'

const line = (...tokens: [string, string][]): LineText => {
  const out: LineText = { text: tokens.map((t) => t[0]).join(''), tokens: [], morae: [] }
  tokens.forEach(([surface, reading], tokenIndex) => {
    const m = splitMorae(reading)
    out.tokens.push({ surface, reading, furigana: [], pos: '', moraStart: out.morae.length, moraCount: m.length })
    out.morae.push(...m.map((kana) => ({ kana, tokenIndex })))
  })
  return out
}
const compare = (a: LineText, b: LineText | null) => {
  const h = compareHeard(a, b?.text ?? '', b)
  if (h.state !== 'done') throw new Error('not done')
  return h
}

describe('what Whisper heard', () => {
  it('counts sounds, not kanji', () => {
    const h = compare(line(['箸', 'はし'], ['を', 'お'], ['持つ', 'もつ'], ['。', '']), line(['橋', 'ハシ'], ['を', 'を'], ['もつ', 'もつ']))
    expect(h.same).toBe(1)
    expect(h.parts.every((p) => p.ok)).toBe(true)
  })
  it('writes long vowels one way', () => {
    expect(sounds(['と', 'う', 'きょ', 'う'])).toEqual(sounds(['ト', 'ー', 'キョ', 'ー']))
    expect(sounds(['せ', 'ん', 'せ', 'い'])).toEqual(['せ', 'ん', 'せ', 'ー'])
    expect(sounds(['あ', 'い'])).toEqual(['あ', 'い'])
  })
  it('marks the word that differs', () => {
    const h = compare(line(['いい', 'いい'], ['天気', 'てんき'], ['です', 'です']), line(['いい', 'いい'], ['電気', 'でんき'], ['です', 'です']))
    expect(h.parts.map((p) => p.ok)).toEqual([true, false, true])
    expect(h.same).toBeCloseTo(6 / 7)
    expect(h.caught).toEqual([true, true, false, true, true, true, true])
  })
  it('lets a kanji be read the way that fits', async () => {
    const want = line(['橋', 'はし'], ['の', 'の'], ['そば', 'そば'])
    const got = line(['端', 'はじ'], ['の', 'の'], ['そば', 'そば'])
    const word = (w: string, kana: string) => ({ word: w, kana, morae: splitMorae(kana), accents: [0] })
    const readings = await otherReadings(got, async () => [word('端', 'はじ'), word('端', 'はし'), word('端末', 'たんまつ')])
    expect(readings).toEqual(new Map([['端', [['は', 'し']]]]))
    expect(compareHeard(want, got.text, got, readings)).toMatchObject({ same: 1, caught: [true, true, true, true, true] })
    expect(compareHeard(want, got.text, got)).toMatchObject({ caught: [true, false, true, true, true] })
  })
  it('notices another sentence, and silence', () => {
    expect(compare(line(['お楽しみ', 'おたのしみ'], ['に', 'に']), line(['行き', 'いき'], ['ます', 'ます'])).same).toBeLessThan(OTHER_WORDS)
    expect(compare(line(['雨', 'あめ']), null)).toMatchObject({ text: '', same: 0, parts: [] })
  })
})
