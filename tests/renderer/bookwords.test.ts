import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnownWords, LineText } from '../../src/shared/types'
import { analyzeLine } from '../../src/engine/text/analyze'
import { textTools } from '../engine/helpers'

const calls: string[] = []
let read: (t: string) => LineText
vi.mock('@/lib/engine', () => ({ engine: { analyzeText: async (t: string) => { calls.push(t); return read(t) } }, useAwake: () => {} }))
const { countWords, coverageOf, unmarked, wordList } = await import('../../src/renderer/src/books/count')
const { percents } = await import('../../src/renderer/src/books/Coverage')
const { examplesOf, findForm } = await import('../../src/renderer/src/books/example')
const { restOf } = await import('../../src/renderer/src/books/MarkRest')
const { bookFurigana, inKana, misread } = await import('../../src/renderer/src/books/spoken')
const { findInCues } = await import('../../src/renderer/src/books/speak')
const { chapterName, sentencesOf } = await import('../../src/renderer/src/books/card')
const { statusWants } = await import('../../src/renderer/src/lib/furigana')
const { cached, prepareTexts, readMarks } = await import('../../src/renderer/src/books/words')
const { joinTexts, pieces, BATCH } = await import('../../src/renderer/src/books/analyze')
const { lineLevels, wordHeads } = await import('../../src/renderer/src/lib/known')
const { placeAt } = await import('../../src/renderer/src/popup/place')
const { reviewWord } = await import('../../src/renderer/src/popup/word')

const words = (own: KnownWords['own']): KnownWords => ({ own, asb: {}, asbBase: {}, anki: {} })
const surfaces = (l: LineText) => l.tokens.map((t) => t.surface)
beforeAll(async () => { const tools = await textTools(); read = (t) => analyzeLine(t, tools) })
beforeEach(() => { calls.length = 0 })

describe('the words of a book', () => {
  it('tell names, numbers and grammar words from the rest', () => {
    const kinds = (t: string) => Object.fromEntries(read(t).tokens.filter((x) => x.kind).map((x) => [x.surface, x.kind]))
    expect(kinds('鎌倉で田中さんに会うことにした。')).toMatchObject({ 鎌倉: 'name', 田中: 'name', さん: 'grammar', こと: 'grammar' })
    expect(kinds('本を読む')).toEqual({ を: 'grammar' })
  })
  it('are counted once with their endings', () => {
    const counts = new Map<string, number>()
    for (const t of ['雨が降っている。', '雨が降った。田中さんが来る。']) countWords(read(t), counts)
    const list = wordList(counts)
    expect(list).toContainEqual(['雨', '', 2, 0])
    expect(list.filter(([, form]) => form === '降る')).toEqual([['降っ', '降る', 2, 0]])
    expect(list.find(([s]) => s === '田中')?.[3]).toBe(2)
    const of = coverageOf({ version: 1, words: list }, words({ 雨: 5, 降る: 2 }))
    expect(of).toMatchObject({ words: 5, known: 0.4, learning: 0.4, different: 3, differentKnown: 1 })
    expect(coverageOf({ version: 1, words: list }, words({ 雨: 5, 降る: 2, 来る: -1 }))).toMatchObject({ words: 4, known: 0.5 })
    expect(unmarked({ version: 1, words: list }, words({ 雨: 5 })).map((w) => [w.form, w.count])).toEqual([['降る', 2], ['来る', 1]])
    // “Not seen” is still to be learned, “New” is not.
    expect(unmarked({ version: 1, words: list }, words({ 雨: 0, 降る: 1 })).map((w) => w.form)).toEqual(['雨', '来る'])
  })
  it('without an entry are left out when asked to, unless they have a level', () => {
    const list: [string, string, number, 0][] = [['雨', '', 2, 0], ['竈門', '', 2, 0]]
    const no = (surface: string) => surface === '竈門'
    expect(coverageOf({ version: 1, words: list }, words({ 雨: 5 }), no)).toMatchObject({ words: 2, known: 1, different: 1 })
    expect(coverageOf({ version: 1, words: list }, words({ 雨: 5, 竈門: 1 }), no)).toMatchObject({ words: 4, known: 0.5 })
    expect(unmarked({ version: 1, words: list }, words({}), no).map((w) => w.form)).toEqual(['雨'])
  })
  it('make shares that add up and never promise too much', () => {
    expect(percents({ known: 0.996, learning: 0.004 })).toEqual({ known: 99, learning: 0, rest: 1 })
    expect(percents({ known: 0.82, learning: 0.05 })).toEqual({ known: 82, learning: 5, rest: 13 })
    expect(percents({ known: 1, learning: 0 })).toEqual({ known: 100, learning: 0, rest: 0 })
  })
  it('without a level can be marked together, names last', () => {
    expect(restOf([read('鎌倉で友達が三回も電報を受け取ったのを知った。')], words({ 知る: 1 }))).toEqual(
      expect.arrayContaining([{ word: '友達', name: false }, { word: '電報', name: false }, { word: '受け取る', name: false }]))
    const rest = restOf([read('鎌倉で友達が三回も電報を受け取ったのを知った。')], words({ 知る: 1 }))
    expect(rest.at(-1)).toEqual({ word: '鎌倉', name: true })
    expect(rest.map((r) => r.word)).not.toContain('知る')
  })
})

describe('the page of a book', () => {
  it('shows marks by level, and which readings are needed', () => {
    const line = read('先生が呼んだことを。')
    const heads = wordHeads(line)
    const levels = lineLevels(line, words({ 先生: 5, 呼ぶ: 2 }), heads)
    const by = <T,>(l: T[]) => Object.fromEntries(surfaces(line).map((s, i) => [s, l[i]]))
    expect(by(readMarks(line, heads, levels, false))).toMatchObject({ 先生: undefined, 呼ん: 'l2', こと: undefined })
    expect(by(readMarks(line, heads, levels, true))).toMatchObject({ 先生: 'l5' })
    expect(by(statusWants(line, heads, levels, { levels: [0, 1, 2, 3], plain: false }))).toMatchObject({ 先生: false, 呼ん: true })
    expect(by(statusWants(line, heads, null, { levels: [], plain: false }))).toMatchObject({ 先生: true, 呼ん: true })
  })
  it('keeps what it analyzed, up to a limit', async () => {
    prepareTexts(['一つ目の文。', '二つ目の文。'])
    await vi.waitFor(() => expect(cached().texts).toHaveLength(2))
    prepareTexts(['一つ目の文。'])
    expect(calls).toHaveLength(2)
    prepareTexts(Array.from({ length: 30 }, (_, i) => `${i}${'あ。'.repeat(500)}`))
    await vi.waitFor(() => expect(cached().size).toBeGreaterThan(20_000))
    await vi.waitFor(() => expect(calls).toHaveLength(32))
    expect(cached().size).toBeLessThanOrEqual(24_000)
    expect(cached().texts).not.toContain('二つ目の文。')
  })
  it('cuts long texts into pieces that fit together again', () => {
    const text = '雨が降った。'.repeat(700)
    const cut = pieces(text)
    expect(cut.join('')).toBe(text)
    expect(Math.max(...cut.map((p) => p.length))).toBeLessThanOrEqual(BATCH)
    const [a, b] = [read('雨が降った。'), read('橋を渡る。')]
    const both = joinTexts([a, b])
    expect(both.text).toBe('雨が降った。橋を渡る。')
    both.tokens.forEach((t, i) => both.morae.slice(t.moraStart, t.moraStart + t.moraCount).forEach((m) => expect(m.tokenIndex).toBe(i)))
  })
})

describe('what the voice says of a book', () => {
  const said = (kana: string[]) => kana.map((k) => ({ kana: k, high: false }))
  const lines = (text: string, kana: string[]) => [{ text, line: read(text), said: said(kana) as never }]
  it('is written in kana where the book reads a word in another way', () => {
    const text = '私は先生と呼んだ。'
    const kana = [{ from: 0, to: 1, ruby: 'わたくし' }, { from: 2, to: 4, ruby: 'せんせい' }]
    const wrong = misread(text, kana, lines(text, ['わ', 'た', 'し', 'わ', 'せ', 'ん', 'せ', 'え', 'と', 'よ', 'ん', 'だ']))
    expect(wrong).toEqual([kana[0]])
    expect(inKana(text, wrong)).toBe('わたくしは先生と呼んだ。')
    expect(bookFurigana(read(text), kana)).toBe('私[わたくし]は 先生[せんせい]と 呼[よ]んだ。')
  })
  it('is found again in the lines of the recording', () => {
    const cues = [{ id: '0', start: 0, end: 1, text: '「はい。' }, { id: '1', start: 1, end: 2, text: 'そうです。」' }]
    expect(findInCues('「はい。そうです。」', cues, { from: 4, to: 6 })).toEqual({ cue: cues[1], at: { from: 0, to: 2 } })
  })
})

describe('cards from a book', () => {
  const block = { type: 'p' as const, runs: ['雨だ。', { text: '私', ruby: 'わたくし' }, 'は傘を持って出掛けたのである。', '傘下の会社。'] }
  it('know the sentences with their readings, and the chapter', () => {
    const s = sentencesOf(block, { chapter: 1, block: 0 })
    expect(s.map((x) => x.text)).toEqual(['雨だ。', '私は傘を持って出掛けたのである。', '傘下の会社。'])
    expect(s[1].kana).toEqual([{ from: 3, to: 4, ruby: 'わたくし' }])
    const at = (chapter: number, title: string) => ({ title, level: 1, place: { chapter, block: 0, at: 0 } })
    expect(chapterName({ contents: [at(0, '一'), at(1, '二'), at(2, '三')] }, s[1])).toBe('二')
  })
  it('take a sentence that really has the word', async () => {
    const chapter = { blocks: [block] }
    vi.stubGlobal('window', { yokuyo: { books: { search: async () => [{ place: { chapter: 0, block: 0, at: 5 }, before: '', hit: '傘', after: '' }], chapter: async () => chapter } } })
    const [e] = await examplesOf({ id: 'b' }, { form: '傘', surface: '傘' })
    expect(e?.said.text).toBe('私は傘を持って出掛けたのである。')
    expect(e?.said.text.slice(...e.at)).toBe('傘')
    expect(findForm(read('傘を持って出掛けた。'), '持つ')).toEqual([2, 5])
    expect(await examplesOf({ id: 'b' }, { form: '傘', surface: '傘' }, 8)).toHaveLength(1)
    // Only what was read: the reader stopped before that sentence.
    expect(await examplesOf({ id: 'b' }, { form: '傘', surface: '傘' }, 8, { chapter: 0, block: 0, at: 3 })).toEqual([])
    vi.unstubAllGlobals()
  })
  it('review the word with its endings', () => {
    const text = read('傘を持っていた。')
    expect(reviewWord(text, { from: 2, to: 3 })?.range.from).toBe(2)
  })
})

describe('the place of the pop-up', () => {
  const view = { width: 1280, height: 800 }
  it('is beside a word in vertical text, and never over it', () => {
    const word = { left: 850, top: 690, right: 880, bottom: 740 }
    const a = placeAt([word], 416, 260, view, true)
    expect(a.left + 416).toBeLessThan(word.left)
    expect(a.top + 260).toBeLessThanOrEqual(800)
    const left = { left: 120, top: 100, right: 150, bottom: 140 }
    expect(placeAt([left], 416, 260, view, true).left).toBeGreaterThan(left.right)
  })
  it('is below a word in a text, and above one near the edge', () => {
    expect(placeAt([{ left: 400, top: 100, right: 440, bottom: 130 }], 416, 260, view, false).top).toBeGreaterThan(130)
    const low = placeAt([{ left: 1200, top: 700, right: 1240, bottom: 730 }], 416, 260, view, false)
    expect(low.top + 260).toBeLessThan(700)
    expect(low.left + 416).toBeLessThanOrEqual(1272)
  })
})
