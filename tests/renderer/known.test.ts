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
