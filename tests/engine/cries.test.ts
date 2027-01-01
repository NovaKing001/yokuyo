import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { isCry } from '../../src/engine/text/cries'
import { WordIndex } from '../../src/engine/text/lookup'
import { scanLine } from '../../src/engine/text/scan'
import { restOf } from '../../src/renderer/src/books/MarkRest'
import { lineLevels } from '../../src/renderer/src/lib/known'
import { aroundOf, sentenceAt } from '../../src/renderer/src/popup/point'
import type { KnownWords } from '../../src/shared/types'
import { root, textTools } from './helpers'

const line = async (t: string) => analyzeLine(t, await textTools())
const index = new WordIndex(...(['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()) as [string, string]))
const words = (w: Partial<KnownWords>): KnownWords => ({ own: {}, asb: {}, asbBase: {}, anki: {}, skipCries: true, ...w })

describe('cries', () => {
  it('are told from words', () => {
    for (const c of ['うわっ', 'うわあっ', 'うわあああ', 'ぐうっ', 'フゥ', 'ぐっぐぐ', 'ぐわっ', 'はぁ', 'あっ', 'んっ', 'きゃあ', 'ひいっ', 'えへへ', 'ハハハ', 'うえっ', 'とおっ', 'フッ']) expect(isCry(c), c).toBe(true)
    for (const w of ['はは', 'やっと', 'もっと', 'きっと', 'はい', 'うん', 'いい', 'おう', 'かう', 'くう', 'とお', 'うお座', 'いえ', 'うえの', 'あお', 'ふく', 'ひと']) expect(isCry(w), w).toBe(false)
  })
  it('stay one word, wherever they stand', async () => {
    for (const t of ['へ…？ うわっ！', 'うわっ', 'ぐわっ うわっ ああっ']) expect((await line(t)).tokens.find((k) => k.surface === 'うわっ')).toMatchObject({ kind: 'cry', moraCount: 3 })
    const l = await line('へ…？ うわっ！')
    expect(l.tokens.map((k) => k.surface).join('')).toBe(l.text)
    expect(l.morae).toHaveLength(4)
    // not in the middle of a sentence, and no particle after a bracket
    expect((await line('言われている… えーい 何を')).tokens.find((k) => k.surface === 'えーい')).toMatchObject({ kind: 'cry' })
    expect((await line('「水」は…')).tokens.some((k) => k.kind === 'cry')).toBe(false)
    expect((await line('歯はおおい')).tokens.some((k) => k.kind === 'cry')).toBe(false)
  })
  it('open no word that only sounds like a part of them', async () => {
    expect(scanLine(await line('へ…？ うわっ！'), 5, index)).toMatchObject([{ from: 4, to: 7, word: 'うわっ', entry: null, cry: true }])
    expect(scanLine(await line('ふう、疲れた'), 0, index)[0].entry).toBeNull()
  })
  it('gives a word that is cut off with っ back to itself', async () => {
    const of = async (t: string) => (await line(t)).tokens.filter((k) => k.moraCount).map((k) => [k.surface, k.dictionaryForm])
    expect(await of('はいっ！')).toEqual([['はいっ', 'はい']])
    expect(await of('待てっ')).toEqual([['待てっ', '待つ']])
    expect(await of('うるさいっ！')).toEqual([['うるさいっ', 'うるさい']])
    expect(await of('もっと')).toEqual([['もっと', undefined]])
    expect(scanLine(await line('はいっ！'), 0, index)[0]).toMatchObject({ word: 'はい', to: 3, entry: { word: { word: 'はい' } } })
  })
  it('count as ignored until they get a status', async () => {
    const l = await line('へ…？ うわっ！')
    const at = l.tokens.findIndex((t) => t.surface === 'うわっ')
    expect(lineLevels(l, words({}))[at]).toBe(-1)
    expect(lineLevels(l, words({ own: { うわっ: 2 } }))[at]).toBe(2)
    expect(lineLevels(l, words({ skipCries: false }))[at]).toBe(0)
    expect(restOf([l], words({ skipCries: false }))).toEqual([])
  })
  it('a sentence is looked at with what stands around it', () => {
    const t = 'へ…？ うわっ！ 逃げろ'
    const s = sentenceAt(t, 5)
    expect([t.slice(s.from, s.to), aroundOf(t, s)]).toEqual([' うわっ', { before: 'へ…？', after: '！' }])
  })
})
