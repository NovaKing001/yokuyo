import { describe, expect, it } from 'vitest'
import type { KnownWords } from '../../src/shared/types'
import { mergeSettings } from '../../src/main/settings'
import { cleanKnownColors, cleanKnownNames, knownName } from '../../src/shared/known'
import { analyzeLine } from '../../src/engine/text/analyze'
import { findLevel, lineLevels, markOf } from '../../src/renderer/src/lib/known'
import { findAgain, joinLines } from '../../src/renderer/src/lib/mining'
import { textTools } from '../engine/helpers'

const words = (w: Partial<KnownWords>): KnownWords => ({ own: {}, asb: {}, asbBase: {}, anki: {}, ...w })
const levels = async (line: string, w: Partial<KnownWords>) => {
  const text = analyzeLine(line, await textTools())
  return Object.fromEntries(lineLevels(text, words(w)).map((l, i) => [text.tokens[i].surface, l]))
}

describe('known words', () => {
  it('are shown with a line, in color or with both, and with a line unless asked otherwise', () => {
    expect(mergeSettings({ knownWords: true }).knownLook).toBe('line')
    for (const look of ['line', 'text', 'both']) expect(mergeSettings({ knownLook: look }).knownLook).toBe(look)
    for (const bad of ['blink', 3, null]) expect(mergeSettings({ knownLook: bad }).knownLook).toBe('line')
  })
  it('counts a word that no dictionary has as ignored when asked to, unless it has a level', async () => {
    const text = analyzeLine('藤沢で傘を買う', await textTools())
    const of = (w: KnownWords, missing?: (t: { surface: string }) => boolean) => Object.fromEntries(lineLevels(text, w, undefined, missing).map((l, i) => [text.tokens[i].surface, l]))
    const no = (t: { surface: string }) => t.surface === '藤沢'
    expect(of(words({}), no)).toMatchObject({ 藤沢: -1, 傘: of(words({})).傘 })
    expect(of(words({ own: { 藤沢: 2 } }), no).藤沢).toBe(2)
    expect(of(words({})).藤沢).not.toBe(-1)
  })
  it('takes your own mark first, then asbplayer, then Anki', () => {
    const w = words({ own: { 雨: 1 }, asb: { 雨: 5, 降っ: 3 }, asbBase: { 降る: 2 }, anki: { 雨: 4, 飴: 4 } })
    expect(findLevel(w, ['雨'])).toEqual({ level: 1, source: 'own' })
    expect(findLevel(w, ['降っ', '降る'])).toEqual({ level: 3, source: 'asb' })
    expect(findLevel(w, ['降り', '降る'])).toEqual({ level: 2, source: 'asb' })
    expect(findLevel(w, ['飴'])).toEqual({ level: 4, source: 'anki' })
    expect(findLevel(w, ['constructor'])).toBeNull()
  })
  it('gives endings the level of their word, and particles and marks none', async () => {
    expect(await levels('今日は雨が降っていた。', { asbBase: { 降る: 2 }, anki: { 雨: 5 } })).toEqual({ 今日: 0, は: null, 雨: 5, が: null, 降っ: 2, て: 2, い: 2, た: 2, '。': null })
    expect(await levels('勉強しました', { anki: { 勉強: 4 } })).toEqual({ 勉強: 4, し: 4, まし: 4, た: 4 })
    // here いる is the word itself
    expect((await levels('猫がいる', { anki: { 猫: 5 } })).いる).toBe(0)
  })
  it('lets する and いる after another word show a level of their own, with their endings', async () => {
    expect(await levels('口の中がシャリシャリしますけど', { own: { シャリシャリ: 1, する: 5 } })).toMatchObject({ シャリシャリ: 1, し: 5, ます: 5 })
    expect(await levels('勉強しました', { own: { 勉強: 1 }, asb: { する: 5 } })).toEqual({ 勉強: 1, し: 5, まし: 5, た: 5 })
    expect(await levels('雨が降っていた', { own: { 降る: 2, いる: 5 } })).toMatchObject({ 降っ: 2, て: 2, い: 5, た: 5 })
    // without one they go with the word, and the whole expression comes first
    expect(await levels('勉強しました', { own: { 勉強: 1 } })).toEqual({ 勉強: 1, し: 1, まし: 1, た: 1 })
    expect(await levels('勉強しました', { own: { 勉強: 1, する: 5, 勉強する: 3 } })).toEqual({ 勉強: 3, し: 3, まし: 3, た: 3 })
  })
  it('gives a phrase that was marked as one its own level, over the words in it', async () => {
    const own = { お疲れさま: 1, お疲れさまでした: 4 } as const
    expect(new Set(Object.values(await levels('お疲れさまでした', { own })))).toEqual(new Set([4]))
    // without a mark of the phrase the word keeps its own, and です none
    expect(await levels('お疲れさまでした', { own: { お疲れさま: 1 } })).toMatchObject({ お疲れさま: 1, でし: null, た: null })
    // です shows what it was given by hand, but nothing from a word list
    expect(await levels('お疲れさまでした', { own: { お疲れさま: 1, です: 3 } })).toMatchObject({ お疲れさま: 1, でし: 3, た: 3 })
    expect(await levels('お疲れさまでした', { own: { お疲れさま: 1 }, asb: { です: 3 } })).toMatchObject({ でし: null, た: null })
    // with its endings, and not one step further
    expect(await levels('気がしたから帰る', { own: { 気がする: 3, 帰る: 2 } })).toEqual({ 気: 3, が: 3, し: 3, た: 3, から: null, 帰る: 2 })
    expect(await levels('勉強しました', { own: { 勉強: 1, 勉強する: 5 } })).toEqual({ 勉強: 5, し: 5, まし: 5, た: 5 })
    // short kana that only meet by chance
    expect(await levels('これはいい', { own: { これは: 4 } })).toMatchObject({ これ: 0, は: null })
  })
  it('draws nothing under words that are known well, unless asked to', () => {
    expect([0, 1, 2, 3, 4, 5, -1, null].map((l) => markOf(l as never, false))).toEqual(['l0', 'l1', 'l2', 'l3', 'l4', undefined, undefined, undefined])
    expect(markOf(5, true)).toBe('l5')
  })
  it('keeps names of your own, and only those', () => {
    expect(cleanKnownNames({ 3: ' Almost ', 2: 'Learning', 1: '', 9: 'x', 4: 7 })).toEqual({ 3: 'Almost' })
    expect([3, 5, -1].map((l) => knownName({ 3: 'Almost' }, l as never))).toEqual(['Almost', 'Known', 'Ignored'])
  })
  it('keeps colors of your own, and only those', () => {
    expect(cleanKnownColors({ 3: '#12AB9f', 2: 'red', 1: '#fff', 0: 7, 9: '#000000', [-1]: '#000000' })).toEqual({ 3: '#12ab9f' })
    expect(mergeSettings({ knownColors: { 1: '#112233' } }, { knownColors: {} }).knownColors).toEqual({})
  })
  it('stays quick with many words', async () => {
    const many = Object.fromEntries(Array.from({ length: 30_000 }, (_, i) => [`語${i}`, 5 as const]))
    const text = analyzeLine('今日は雨が降っていたから、図書館で勉強しました。', await textTools())
    const t = performance.now()
    for (let i = 0; i < 1000; i++) lineLevels(text, words({ asb: many, asbBase: many, anki: many }))
    expect(performance.now() - t).toBeLessThan(1000)
  })
})

describe('changing a card', () => {
  it('joins lines', () => {
    expect(joinLines('雨だ。', '帰ろう')).toBe('雨だ。帰ろう')
    expect(joinLines('雨だ', '帰ろう')).toBe('雨だ　帰ろう')
    expect(joinLines('', '帰ろう')).toBe('帰ろう')
  })
  it('finds the word again, nearest to where it was', () => {
    expect(findAgain('雨と雨', '雨', 2)).toEqual([2, 3])
    expect(findAgain('雨と雨', '雨', 0)).toEqual([0, 1])
    expect(findAgain('晴れ', '雨', 0)).toBeUndefined()
  })
})

describe('pieces that asbplayer saves like words', () => {
  const asb = { されるの: 1, されていまし: 1, 上回って: 1, する: 5, 確認: 5, 指定: 5, の: 5, いる: 5, ありがとうございます: 3 } as const
  const w = { asb, asbBase: { する: 5, 上回る: 1 }, real: new Set(['する', 'ありがとうございます', '上回る']) } as const
  it('do not hide the status of the word that the pop-up opens', async () => {
    expect(await levels('確認されるのでは', w)).toMatchObject({ 確認: 5, さ: 5, れる: 5 })
    expect((await levels('確認されるのでは', w)).の).not.toBe(1)
    expect(await levels('指定されていました', w)).toMatchObject({ 指定: 5, さ: 5, れ: 5, て: 5, い: 5, まし: 5, た: 5 })
    expect(await levels('平均を上回っている', w)).toMatchObject({ 上回っ: 1, て: 1, いる: 5 })
  })
  it('show the status of the dictionary form when asbplayer has another for the form', async () => {
    expect((await levels('強く押す', { asb: { 強く: 5, 強い: 4 } })).強く).toBe(4)
    expect((await levels('食べちゃった', { asb: { 食べ: -1 }, asbBase: { 食べる: 5 } })).食べ).toBe(5)
    expect((await levels('食べちゃった', { own: { 食べ: 2 }, asb: { 食べる: 5 } })).食べ).toBe(2)
  })
  it('still count when the dictionary has them, or when marked by hand', async () => {
    expect(Object.values(await levels('ありがとうございます', w))).toEqual([3, 3, 3].slice(0, Object.keys(await levels('ありがとうございます', w)).length))
    expect(await levels('確認されるのでは', { ...w, own: { されるの: 2 } })).toMatchObject({ さ: 2, れる: 2, の: 2 })
  })
})
