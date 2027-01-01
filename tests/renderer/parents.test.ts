import { mkdtemp } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Known } from '../../src/main/known'
import { mergeSettings } from '../../src/main/settings'
import { parentIn, usualParent } from '../../src/shared/parents'
import type { KnownWords } from '../../src/shared/types'
import { analyzeLine } from '../../src/engine/text/analyze'
import { WordIndex } from '../../src/engine/text/lookup'
import { scanLine } from '../../src/engine/text/scan'
import { coverageOf, unmarked } from '../../src/renderer/src/books/count'
import { restOf } from '../../src/renderer/src/books/MarkRest'
import { findLevel, lineLevels } from '../../src/renderer/src/lib/known'
import { root, textTools } from '../engine/helpers'

const words = (w: Partial<KnownWords>): KnownWords => ({ own: {}, asb: {}, asbBase: {}, anki: {}, ...w })
const levels = async (line: string, w: Partial<KnownWords>, missing?: () => boolean) => {
  const text = analyzeLine(line, await textTools())
  return Object.fromEntries(lineLevels(text, words(w), undefined, missing).map((l, i) => [text.tokens[i].surface, l]))
}
let index: WordIndex
beforeAll(() => { const [a, m] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()); index = new WordIndex(a, m) })

describe('parent words', () => {
  it('has a parent for what only says that something can be done, and for nothing else', () => {
    expect(['書ける', '読める', '話せる', '泳げる', '待てる', '死ねる', '遊べる', '行ける', '見れる', '買える'].map(usualParent)).toEqual(['書く', '読む', '話す', '泳ぐ', '待つ', '死ぬ', '遊ぶ', '行く', '見る', '買う'])
    for (const w of ['開ける', '付ける', '立てる', '入れる', '見える', '切れる', '取れる', '食べる', '売れる', '育てる', '続ける', 'かける', '書く', 'る', '']) expect(usualParent(w)).toBeUndefined()
  })
  it('shows the status of the parent until the word has its own', async () => {
    expect(await levels('漢字が書けない', { own: { 書く: 4 } })).toMatchObject({ 書け: 4, ない: 4 })
    expect(await levels('漢字が書けない', { own: { 書く: 4, 書ける: 2 } })).toMatchObject({ 書け: 2 })
    expect(await levels('漢字が書けない', { own: { 書く: 4 }, follow: false })).toMatchObject({ 書け: 0 })
    expect(await levels('漢字が書けない', { own: { 書く: 4 }, parents: { 書ける: '' } })).toMatchObject({ 書け: 0 })
    expect(findLevel(words({ asbBase: { 書く: 3 } }), ['書ける'])).toEqual({ level: 3, source: 'asb', via: '書く' })
  })
  it('puts a parent chosen by hand before asbplayer and Anki, and one of its own behind them', () => {
    const w = { own: { 書く: 5 }, anki: { 書ける: 2, 大人しい: 1 } } as const
    expect(findLevel(words(w), ['書ける'])).toEqual({ level: 2, source: 'anki' })
    expect(findLevel(words({ ...w, parents: { 書ける: '書く' } }), ['書ける'])).toMatchObject({ level: 5, via: '書く' })
    // a parent without a status takes nothing away
    expect(findLevel(words({ ...w, parents: { 大人しい: '大人' } }), ['大人しい'])).toEqual({ level: 1, source: 'anki' })
  })
  it('goes on from parent to parent, but never in a circle', () => {
    expect(findLevel(words({ own: { 甲: 3 }, parents: { 丙: '乙', 乙: '甲' } }), ['丙'])).toMatchObject({ level: 3, via: '乙' })
    expect(findLevel(words({ parents: { 甲: '乙', 乙: '甲' } }), ['甲'])).toBeNull()
    expect(parentIn({}, ['constructor'])).toBeNull()
  })
  it('lets one form have a status of its own', async () => {
    const own = { 食べる: 5, 食べた: 2 } as const
    expect(await levels('もう食べた', { own })).toMatchObject({ 食べ: 2, た: 2 })
    expect(await levels('まだ食べない', { own })).toMatchObject({ 食べ: 5, ない: 5 })
  })
  it('keeps られる and せる with their verb', async () => {
    expect(await levels('野菜が食べられない', { own: { 食べる: 4 }, asb: { られる: 1 } })).toMatchObject({ 食べ: 4, られ: 4, ない: 4 })
    expect(await levels('本を読まされた', { own: { 読む: 3 }, asb: { する: 1 } })).toMatchObject({ 読ま: 3, さ: 3, れ: 3, た: 3 })
    expect(await levels('勉強をする', { own: { する: 2 } })).toMatchObject({ する: 2 })
    // a mark made by hand still shows
    expect(await levels('食べられる', { own: { 食べる: 4, られる: 1 } })).toMatchObject({ 食べ: 4, られる: 1 })
  })
  it('opens the verb when its られる is pointed at', async () => {
    const at = async (line: string, i: number) => { const l = analyzeLine(line, await textTools()); return scanLine(l, i, index).map((w) => [w.word, line.slice(w.from, w.to)]) }
    expect(await at('野菜が食べられない', 5)).toContainEqual(['食べる', '食べられない'])
    expect(await at('野菜が食べられない', 3)).toContainEqual(['食べる', '食べられない'])
    expect(await at('彼は行かせた', 4)).toContainEqual(['行く', '行かせた'])
  })
  it('knows a word in kana by its card in kanji where nothing else is meant', async () => {
    const kana = Object.fromEntries(index.kanaOf(['鞄', '食べる', '雨', '飴', '橋', '箸', '猫', '鱚', '無い']).map(([k, w]) => [k, [w]]))
    expect(kana).toMatchObject({ かばん: ['鞄'], たべる: ['食べる'], ねこ: ['猫'] })
    for (const k of ['あめ', 'はし', 'きす']) expect(kana).not.toHaveProperty(k)
    expect(await levels('カバンとねこ', { anki: { 鞄: 3, 猫: 5 }, kana })).toMatchObject({ カバン: 3, ねこ: 5 })
    expect(await levels('もうたべた', { anki: { 食べる: 4 }, kana })).toMatchObject({ たべ: 4, た: 4 })
  })
  it('counts a word in a book with its parent', async () => {
    const book = { version: 3, words: [['書け', '書ける', 3, 0], ['書く', '', 2, 0], ['謎語', '', 1, 0]] } as never
    expect(coverageOf(book, words({ own: { 書く: 5 } }), (s) => s !== '書く')).toMatchObject({ words: 5, known: 1 })
    expect(unmarked(book, words({}), (s) => s !== '書く')).toEqual([{ form: '書く', surface: '書け', count: 5, forms: ['書ける', '書く'], level: 0 }])
    const line = analyzeLine('字が書けない', await textTools())
    expect(restOf([line], words({ own: { 字: 5 } })).map((w) => w.word)).toEqual(['書く'])
    expect(await levels('字が書けない', {}, () => true)).toMatchObject({ 字: -1, 書け: 0 })
  })
  it('keeps the links, and refuses circles', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'known-'))
    const make = () => new Known({ dir, call: (async () => null) as never, settings: () => ({ on: false, anki: false, deck: '', fields: {} }), changed: () => {} })
    const k = make()
    await k.load()
    await k.link('大人しい', '大人')
    await k.link('書ける', '')
    await k.link('甲', '乙')
    await k.link('甲', null)
    await expect(k.link('大人', '大人しい')).rejects.toThrow('already follows')
    await expect(k.link('大人', '大人')).rejects.toThrow()
    await expect(k.link('書く', '読める')).resolves.toBeUndefined()
    await expect(k.link('', '乙')).rejects.toThrow()
    const again = make()
    await again.load()
    expect(again.words().parents).toEqual({ 大人しい: '大人', 書ける: '', 書く: '読める' })
    expect(mergeSettings({}).knownParents).toBe(true)
  })
})
