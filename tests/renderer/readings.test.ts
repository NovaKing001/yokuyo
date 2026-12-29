import { describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import type { Cue, Reading } from '../../src/shared/types'
import { textKey } from '../../src/renderer/src/lib/review'
import { sliceLine } from '../../src/renderer/src/lib/words'
import type { LineData } from '../../src/renderer/src/studio/controller'
import { textTools } from '../engine/helpers'
import { typedReading } from '../../src/renderer/src/studio/ReadingMenu'

const kata: Reading = { at: 2, text: '方', kana: 'かた', by: 'ear' }

describe('a reading that is typed', () => {
  it('may be kana or romaji', () => {
    expect(['かた', 'カタ', 'ｶﾀ', 'kata', ' Kata '].map(typedReading)).toEqual(['かた', 'かた', 'かた', 'かた', 'かた'])
    expect(typedReading('ラーメン')).toBe('らーめん')
  })
  it('is refused when it can not be read', () => {
    expect(['', '方', 'k', 'かた1', '<b>', 'あ'.repeat(41)].map(typedReading)).toEqual([null, null, null, null, null, null])
  })
})

describe('readings elsewhere', () => {
  it('keep takes of two readings apart', () => {
    expect(textKey({ cueText: 'あの方' })).toBe('あの方')
    expect(textKey({ cueText: 'あの方', readings: [kata] })).not.toBe(textKey({ cueText: 'あの方', readings: [{ ...kata, kana: 'ほう' }] }))
  })
  it('go along with the picked words', async () => {
    const text = analyzeLine('あの方が', await textTools(), [kata])
    const kana = text.morae.map((m) => m.kana)
    const line = { cue: { id: 'a', start: 0, end: 1, text: text.text, readings: [kata] } as Cue, text, kana, timings: kana.map((k, i) => ({ kana: k, start: i / 5, end: (i + 1) / 5 })), points: [], heights: kana.map(() => 0), centreHz: 200, voiced: true, range: [-1, 1], settled: true } as unknown as LineData
    const word = sliceLine(line, { from: 1, to: 1 })
    expect([word?.kana, word?.cue.readings]).toEqual([['か', 'た'], [{ ...kata, at: 0 }]])
    expect(sliceLine(line, { from: 0, to: 0 })?.cue.readings).toBeUndefined()
  })
})
