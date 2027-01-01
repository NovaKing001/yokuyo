import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { wordIn } from '../../src/engine/text/clean'
import { WordIndex } from '../../src/engine/text/lookup'
import { findLevel } from '../../src/renderer/src/lib/known'
import { root, textTools } from '../engine/helpers'

let index: WordIndex
beforeAll(() => { const [a, m] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()); index = new WordIndex(a, m) })
const clean = async (w: string) => wordIn(w, await textTools(), index)

describe('pieces in a list from another program', () => {
  it.each([
    ['自分で', '自分'], ['されるの', 'する'], ['されていまし', 'する'], ['下げて', '下げる'], ['強く', '強い'], ['食べちゃった', '食べる'], ['人の', '人'], ['誰だ', '誰'], ['存在する', '存在'], ['言ったって', '言う'], ['ありがとうございます', 'ありがとう'],
  ])('%s counts for %s', async (piece, word) => { expect(await clean(piece)).toBe(word) })
  it.each(['自分', '食べる', '本当に', '思いのまま', '腹を括る', 'かも', 'うわっ', 'OK', '100', '私たち', '一人'])('%s stays as it is', async (w) => { expect(await clean(w)).toBeUndefined() })

  it('counts only when the list has no status for the word itself', () => {
    const words = { own: {}, asb: { 自分で: 4, 自分が: 5, 強い: 2, 強く: 5 }, asbBase: {}, anki: { 誰だ: 3 }, pieces: { 自分: ['自分で', '自分が'], 強い: ['強く'], 誰: ['誰だ'] } } as const
    const w = { ...words, pieces: Object.fromEntries(Object.entries(words.pieces).map(([k, v]) => [k, [...v]])) }
    expect(findLevel(w, ['自分'])).toEqual({ level: 5, source: 'asb' })
    expect(findLevel(w, ['強い'])).toEqual({ level: 2, source: 'asb' })
    expect(findLevel(w, ['誰'])).toEqual({ level: 3, source: 'anki' })
    expect(findLevel({ ...w, own: { 自分: 1 } }, ['自分'])).toEqual({ level: 1, source: 'own' })
  })
})
