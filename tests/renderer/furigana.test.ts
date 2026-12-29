import { beforeAll, describe, expect, it } from 'vitest'
import type { FuriganaWords } from '@shared/furigana'
import type { KnownLevel, KnownWords, LineText } from '@shared/types'
import { analyzeLine } from '@engine/text/analyze'
import { furiganaRules, ruleOf, statusWants, withRule } from '@/lib/furigana'
import { lineLevels, wordHeads } from '@/lib/known'
import { layOut } from '@/reader/text'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SettingsStore, mergeSettings } from '../../src/main/settings'
import { textTools } from '../engine/helpers'

let read: (t: string) => LineText
beforeAll(async () => { const tools = await textTools(); read = (t) => analyzeLine(t, tools) })
const by = <T,>(line: LineText, l: T[]) => Object.fromEntries(line.tokens.map((t, i) => [t.surface, l[i]]))
const rules = (t: string, words: FuriganaWords) => { const line = read(t); return by(line, furiganaRules(line, words)) }
const known = (own: KnownWords['own']): KnownWords => ({ own, asb: {}, asbBase: {}, anki: {} })
const wants = (t: string, own: KnownWords['own'], levels: KnownLevel[], plain = false) => {
  const line = read(t)
  const heads = wordHeads(line)
  return by(line, statusWants(line, heads, lineLevels(line, known(own), heads), { levels, plain }))
}

describe('furigana by status', () => {
  it('shows on the statuses that were ticked, ignored words among them', () => {
    const own: KnownWords['own'] = { 田中: -1, 先生: 5, 傘: 2 }
    expect(wants('田中と先生が傘を買う', own, [0, 1, 2, 3, -1])).toMatchObject({ 田中: true, 先生: false, 傘: true, 買う: true })
    expect(wants('田中と先生が傘を買う', own, [5])).toMatchObject({ 田中: false, 先生: true, 傘: false, 買う: false })
  })
  it('leaves words without a mark to a tick of their own, until they are given a status', () => {
    expect(wants('モデル校に行く', {}, [0])).toMatchObject({ 校: false, 行く: true })
    expect(wants('モデル校に行く', {}, [], true)).toMatchObject({ 校: true, 行く: false })
    expect(wants('モデル校に行く', { 校: 1 }, [1])).toMatchObject({ 校: true })
  })
})
describe('furigana of single words', () => {
  it('goes by the word in all its forms, and only by the whole word', () => {
    expect(rules('母はご飯を食べました', { 母: 'never', 食べる: 'always' })).toMatchObject({ 母: 'never', は: undefined, 食べ: 'always', まし: 'always' })
    expect(rules('母親が来た', { 母: 'never' })).toMatchObject({ 母親: undefined })
    expect(rules('母です', { constructor: 'never' } as FuriganaWords)).toMatchObject({ 母: undefined })
  })
  it('lets a longer expression win over the words in it', () => {
    const line = read('モデル校に行く')
    expect(line.tokens.slice(0, 2).map((t) => t.surface)).toEqual(['モデル', '校'])
    expect(by(line, furiganaRules(line, { モデル校: 'never', 校: 'always' }))).toMatchObject({ 校: 'never' })
  })
  it('is set and taken back for every spelling, and never for kana', () => {
    const set = withRule({ 父: 'always' }, ['母', 'はは'], 'never')
    expect(set).toEqual({ 父: 'always', 母: 'never' })
    expect(ruleOf(set, ['はは', '母'])).toBe('never')
    expect(withRule(set, ['母', 'はは'], undefined)).toEqual({ 父: 'always' })
  })
  it('wins in a book over the way furigana is shown there', () => {
    const line = read('母と父が傘を')
    const show = (f: Parameters<typeof layOut>[1], words: FuriganaWords, hard = false) => layOut([{ text: '母', ruby: 'はは' }, 'と父が傘を'], f, { line, marks: [], hard: line.tokens.map(() => hard), rules: furiganaRules(line, words) })
      .flatMap((s) => s.pieces.flatMap((p) => p.units)).filter((u) => u.ruby).map((u) => u.bits[0].text + (u.always ? '!' : '')).join('')
    expect(show('printed', {})).toBe('母')
    expect(show('printed', { 母: 'never', 傘: 'always' })).toBe('傘')
    expect(show('all', { 母: 'never' })).toBe('父傘')
    expect(show('unknown', { 傘: 'always' })).toBe('傘')
    expect(show('unknown', { 母: 'never' }, true)).toBe('父傘')
    expect(show('point', { 母: 'never', 傘: 'always' })).toBe('父傘!')
    expect(show('none', { 傘: 'always' })).toBe('')
  })
  it('keeps what the book prints by status too when asked to, but not on a word that never has any', () => {
    const line = read('母と父が傘を')
    const show = (o: { hard?: string; words?: FuriganaWords; keep?: boolean; line?: LineText | null }) => layOut([{ text: '母', ruby: 'かか' }, 'と父が傘を'], 'unknown', { line: o.line === undefined ? line : o.line, marks: [], hard: line.tokens.map((t) => t.surface === o.hard), rules: furiganaRules(line, o.words ?? {}), keep: o.keep })
      .flatMap((s) => s.pieces.flatMap((p) => p.units)).filter((u) => u.ruby).map((u) => u.bits[0].text + u.ruby).join(' ')
    expect(show({ keep: true, hard: '傘' })).toBe('母かか 傘かさ')
    expect(show({ keep: false, hard: '傘' })).toBe('傘かさ')
    expect(show({ keep: false, hard: '母' })).toBe('母かか')
    expect(show({ keep: true, words: { 母: 'never' } })).toBe('')
    expect(show({ keep: true, line: null })).toBe('母かか')
  })
})
it('keeps only choices that make sense, and forgets the ones taken back', () => {
  const s = mergeSettings({ furiganaLevels: [5, -1, 9, 'x', 5], furiganaWords: { 母: 'never', 父: 'maybe', '': 'never' } })
  expect(s.furiganaLevels).toEqual([5, -1])
  expect(s.furiganaWords).toEqual({ 母: 'never' })
  expect(mergeSettings(s, { furiganaWords: {} }).furiganaWords).toEqual({})
  expect(mergeSettings(s, { furiganaLevels: [] }).furiganaLevels).toEqual([])
  expect(mergeSettings({ furiganaLevels: 'all' }).furiganaLevels).toEqual([0, 1, 2, 3, -1])
})

it('gives Watch the switch that it shared with Practice before, and leaves it alone afterward', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'yokuyo-')), 'settings.json')
  const load = async (saved: object) => { await writeFile(file, JSON.stringify(saved)); const s = new SettingsStore(file); await s.load(); return s.get() }
  expect(await load({ showFurigana: false, furiganaByStatus: true })).toMatchObject({ showFurigana: false, watchFurigana: false, furiganaByStatus: true })
  expect(await load({ showFurigana: false, watchFurigana: true })).toMatchObject({ showFurigana: false, watchFurigana: true })
  expect(await load({})).toMatchObject({ showFurigana: true, watchFurigana: true })
})
