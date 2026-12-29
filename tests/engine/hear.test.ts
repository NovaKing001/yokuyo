import { describe, expect, it } from 'vitest'
import { hearReadings } from '../../src/engine/core/hear'
import { analyze, analyzeLine } from '../../src/engine/text/analyze'
import { scanLine } from '../../src/engine/text/scan'
import { WordIndex } from '../../src/engine/text/lookup'
import type { Reading } from '../../src/shared/types'
import { AME, KYO, textTools, trackOf, wav } from './helpers'

const sound = (name: string) => wav(`tests/fixtures/${name}.wav`).samples
const ear = (at: number, text: string, kana: string): Reading => ({ at, text, kana, by: 'ear' })
const reads = async (text: string, chosen?: Reading[]) => analyzeLine(text, await textTools(), chosen).tokens.map((t) => t.reading).filter(Boolean)

describe('other readings', () => {
  it('are found for words, forms and numbers', async () => {
    const ways = async (text: string) => analyze(text, await textTools(), { options: true }).options.map((o) => o.map((x) => x.kana))
    expect((await ways('この方が'))[1]).toEqual(expect.arrayContaining(['ほう', 'かた']))
    expect((await ways('行った'))[0]).toEqual(expect.arrayContaining(['いっ', 'おこなっ']))
    expect((await ways('七時に'))[0].slice(0, 2)).toEqual(['しちじ', 'ななじ'])
    expect((await ways('日本の'))[0].slice(0, 2)).toEqual(['にほん', 'にっぽん'])
    expect((await ways('これはペンです')).flat()).toEqual([])
  })
  it('change the kana, the furigana, the accent and the dictionary form', async () => {
    const text = 'あの方の方が'
    expect(await reads(text, [ear(2, '方', 'かた')])).toEqual(['あの', 'かた', 'の', 'ほう', 'が'])
    const line = analyzeLine('雨の中、行った', await textTools(), [ear(4, '行っ', 'おこなっ')])
    const word = line.tokens.find((t) => t.surface === '行っ')!
    expect([word.reading, word.dictionaryForm, word.furigana[0].ruby]).toEqual(['おこなっ', '行う', 'おこな'])
  })
  it('hold for joined words, and for kana that no dictionary has', async () => {
    expect(await reads('一日に', [ear(0, '一日', 'ついたち')])).toEqual(['ついたち', 'に'])
    expect(await reads('七時に', [ear(0, '七時', 'ななじ')])).toEqual(['ななじ', 'に'])
    expect(await reads('宇宙へ', [ear(0, '宇宙', 'そら')])).toEqual(['そら', 'へ'])
  })
  it('do nothing when the word is not there', async () => {
    expect(await reads('雨の方が', [ear(0, '方', 'かた')])).toEqual(await reads('雨の方が'))
  })
  it('decide what the pop-up dictionary shows', async () => {
    const index = new WordIndex('方\tかた\t2\n方\tほう\t1', '')
    const open = async (chosen?: Reading[]) => scanLine(analyzeLine('あの方が', await textTools(), chosen), 2, index).find((s) => s.word === '方')?.entry?.word.kana
    expect(await open([ear(2, '方', 'かた')])).toBe('かた')
    expect(await open([ear(2, '方', 'ほう')])).toBe('ほう')
  })
})

describe('listening for the reading', () => {
  const hear = async (text: string, x: Float32Array, o?: Parameters<typeof hearReadings>[3]) => hearReadings(text, x, await textTools(), o)
  it('takes the one that is said', async () => {
    expect(await hear(AME.replace('雨', '天'), sound('ame_ref'))).toEqual([ear(0, '天', 'あめ')])
    expect(await hear(AME.replace('雨', '天'), sound('ame_ref_with_music'))).toEqual([ear(0, '天', 'あめ')])
    expect(await hear(KYO.replace('今日', '経'), sound('take_kyo_short_vowel'))).toEqual([ear(0, '経', 'きょう')])
  })
  it('works with the pitch too', async () => {
    const x = sound('ame_ref')
    expect(await hear(AME.replace('雨', '天'), x, { track: await trackOf(x) })).toEqual([ear(0, '天', 'あめ')])
  })
  it('keeps the usual reading when that is what is said', async () => {
    expect(await hear(AME, sound('ame_ref'))).toEqual([])
    expect(await hear(KYO, sound('take_kyo_short_vowel'))).toEqual([])
  })
  it('decides nothing when the sound is about something else', async () => {
    expect(await hear(KYO.replace('今日', '経'), sound('ame_ref'))).toEqual([])
    expect(await hear(AME.replace('雨', '天'), sound('silence'))).toEqual([])
  })
  it('leaves alone what was put right by hand', async () => {
    expect(await hear(AME.replace('雨', '天'), sound('ame_ref'), { kept: [{ at: 0, text: '天', kana: 'てん', by: 'hand' }] })).toEqual([])
  })
})
