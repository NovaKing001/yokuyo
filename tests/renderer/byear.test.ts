import { describe, expect, it } from 'vitest'
import type { LineText, MoraResult, MoraVerdict } from '../../src/shared/types'
import { gaps, missedWords } from '../../src/renderer/src/lib/byear'
import { compareHeard } from '../../src/renderer/src/lib/heard'
import { splitMorae } from '../../src/renderer/src/lib/kana'

const line = (...tokens: [string, string][]): LineText => {
  const out: LineText = { text: tokens.map((t) => t[0]).join(''), tokens: [], morae: [] }
  tokens.forEach(([surface, reading], tokenIndex) => {
    const m = splitMorae(reading)
    out.tokens.push({ surface, reading, furigana: [], pos: '', moraStart: out.morae.length, moraCount: m.length })
    out.morae.push(...m.map((kana) => ({ kana, tokenIndex })))
  })
  return out
}
const results = (...v: MoraVerdict[]): MoraResult[] => v.map((verdict, index) => ({ index, verdict }))
const said = line(['駅', 'えき'], ['は', 'わ'], ['どこ', 'どこ'], ['です', 'です'], ['か', 'か'], ['。', ''])
const fine = results(...Array<MoraVerdict>(8).fill('great'))

describe('what was missed when practising by ear', () => {
  it('goes by what Whisper heard, whatever the grade says', () => {
    const heard = compareHeard(said, 'どこですか', line(['どこ', 'どこ'], ['です', 'です'], ['か', 'か']))
    expect([...missedWords(said, fine, heard)!]).toEqual([0, 1])
    expect([...missedWords(said, results(...Array<MoraVerdict>(8).fill('missed')), compareHeard(said, said.text, said))!]).toEqual([])
  })
  it('knows only silent words without Whisper', () => {
    const morae = results('missed', 'missed', 'great', 'missed', 'low', 'ok', 'great', 'great')
    expect([...missedWords(said, morae)!]).toEqual([0])
    expect([...missedWords(said, morae, { state: 'failed' })!]).toEqual([0])
    expect(missedWords(said, morae, { state: 'listening' })).toBeNull()
  })
  it('joins neighbours into one gap', () => {
    expect(gaps(said, new Set([0, 1, 4]))).toEqual([{ from: 0, to: 1 }, { from: 4, to: 4 }])
    expect(gaps(said, new Set())).toEqual([])
  })
})
