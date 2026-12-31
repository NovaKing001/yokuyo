import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { WordIndex } from '../../src/engine/text/lookup'
import { scanLine } from '../../src/engine/text/scan'
import { usualParent } from '../../src/shared/parents'
import { furiganaRules } from '../../src/renderer/src/lib/furigana'
import { lineLevels } from '../../src/renderer/src/lib/known'
import { root, textTools } from './helpers'

let index: WordIndex
beforeAll(() => { const [a, m] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()); index = new WordIndex(a, m) })
const cut = async (line: string) => analyzeLine(line, await textTools()).tokens.map((t) => t.surface).join('|')
const at = async (line: string, i: number) => scanLine(analyzeLine(line, await textTools()), i, index)
const word = async (line: string, i: number, w: string) => (await at(line, i)).find((x) => x.word === w)

describe('forms of a word', () => {
  it('finds the word that a potential form is made from', async () => {
    const base = await word('自由に駆け回れるようになるよ', 5, '駆け回る')
    expect(base).toMatchObject({ from: 3, to: 8, whole: true, of: '駆け回れる', forms: ['potential'] })
    expect(base!.entry!.word.meaning).toBeTruthy()
    expect((await word('走り回れなかった', 1, '走り回る'))?.forms).toEqual(['potential', 'negative', 'past'])
    expect((await word('しゃべれない', 1, 'しゃべる'))?.entry?.word.word).toBe('喋る')
    expect(await word('騒ぎを引き起こせるのか', 4, '引き起こす')).toMatchObject({ forms: ['potential'], entry: expect.anything() })
    expect((await at('山が見える', 2)).some((x) => x.of)).toBe(false)
    expect(['みえる', 'さける', 'つける', 'あける', 'かえる'].map(usualParent)).toEqual(Array(5).fill(undefined))
  })
  it.each([
    ['野菜を食べた', 3, '食べる', ['past']], ['食べられなかった', 0, '食べる', ['potential or passive', 'negative', 'past']], ['本を読まされた', 2, '読む', ['causative', 'passive', 'past']],
    ['名前を呼ばれて', 3, '呼ぶ', ['passive', '-te']], ['ご飯を食べれる', 3, '食べる', ['potential']], ['行きたくない', 0, '行く', ['-tai', 'negative']], ['早く行け', 2, '行く', ['imperative']], ['早く食べろ', 2, '食べる', ['imperative']],
    ['もう行こう', 2, '行く', ['volitional']], ['酒を飲んだら', 2, '飲む', ['-tara']], ['酒を飲んだ', 2, '飲む', ['past']], ['行けばわかる', 0, '行く', ['-ba']], ['高かった', 0, '高い', ['past']], ['早く行く', 0, '早い', ['-ku']], ['行きます', 0, '行く', ['polite']],
  ])('names the form in %s', async (line, i, w, forms) => { expect((await word(line, i, w))?.forms).toEqual(forms) })
  it('names none for the dictionary form, and for a noun', async () => {
    expect((await word('学校に行く', 3, '行く'))?.forms).toBeUndefined()
    expect((await word('行くだろう', 0, '行く'))?.forms ?? []).not.toContain('past')
    expect((await word('雨で休む', 0, '雨'))?.forms).toBeUndefined()
    expect((await word('昨日勉強した', 2, '勉強する'))?.forms ?? ['past']).toEqual(['past'])
  })
  it('shows the status and furigana of the word on the form', async () => {
    const line = analyzeLine('騒ぎを引き起こせるし駆け回れる', await textTools())
    const levels = lineLevels(line, { own: { 引き起こす: 3, 駆け回る: 4 }, asb: {}, asbBase: {}, anki: {} })
    expect(line.tokens.flatMap((t, i) => (/引き|起こせる|駆け回れる/.test(t.surface) ? [levels[i]] : []))).toEqual([3, 3, 4])
    expect(furiganaRules(line, { 駆け回る: 'never' }).at(-1)).toBe('never')
  })
})

describe('ている as people say it', () => {
  it.each([
    ['ぬれてたマント', 'ぬれる', 'ぬれてた', ['-te iru', 'past']], ['パリパリしてる', 'する', 'してる', ['-te iru']], ['まだしてない', 'する', 'してない', ['-te iru', 'negative']], ['本を読んでた', '読む', '読んでた', ['-te iru', 'past']],
    ['本を読んでない', '読む', '読んでない', ['-te iru', 'negative']], ['ご飯を食べてます', '食べる', '食べてます', ['-te iru', 'polite']], ['外に出てる', '出る', '出てる', ['-te iru']], ['月が照ってる', '照る', '照ってる', ['-te iru']],
    ['もうやっとく', 'やる', 'やっとく', ['-te oku']], ['先に読んどいて', '読む', '読んどいて', ['-te oku', '-te']], ['全部食べちゃった', '食べる', '食べちゃった', ['-chau', 'past']], ['ここで待ってろ', '待つ', '待ってろ', ['-te iru']],
    ['まだしとる', 'する', 'しとる', ['-te iru']], ['電気がついてる', 'つく', 'ついてる', ['-te iru']],
  ])('belongs to the verb in %s', async (line, verb, part, forms) => {
    const from = line.indexOf(part)
    // Wherever the pointer is on it, it is this word first, with its own meaning.
    for (let i = from; i < from + part.length; i++) {
      const [first] = (await at(line, i)).filter((w) => w.entry)
      expect(first).toMatchObject({ word: verb, from, to: from + part.length, forms })
    }
  })
  it('leaves 照る, 出る, 解く and ない alone where they are words', async () => {
    const first = async (line: string, i: number) => (await at(line, i)).find((w) => w.entry)?.entry?.word.word
    expect(await first('日がてる', 2)).toBe('照る')
    expect(await first('外にでた', 2)).toBe('出る')
    expect(await first('問題をとく', 3)).toBe('解く')
    expect(await first('お金がない', 3)).toBe('無い')
    expect(await first('食べている', 3)).toBe('居る')
    expect(await first('それについて話す', 0)).toBe('それ')
  })
  it('has the status of its verb, whatever 照る has', async () => {
    const line = analyzeLine('ぬれてたマント', await textTools())
    const levels = lineLevels(line, { own: { 照る: 5, てる: 5, ぬれる: 2 }, asb: { てる: 5 }, asbBase: {}, anki: {} })
    expect(levels).toEqual([2, 2, 2, 0])
    expect(lineLevels(analyzeLine('読んでない', await textTools()), { own: { 読む: 3, ない: 5 }, asb: {}, asbBase: {}, anki: {} })).toEqual([3, 3, 3])
  })
})

describe('common grammar', () => {
  it.each([
    ['弟子だって連れてくればいいんだ', '弟子|だって|連れ|て|くれ|ば|いい|ん|だ'], ['言ってくればいいんじゃない', '言っ|て|くれ|ば|いい|ん|じゃ|ない'],
    ['何をしていたんだ', '何|を|し|て|い|た|ん|だ'], ['連れてくるんだ', '連れ|て|くる|ん|だ'], ['勉強するところだ', '勉強|する|ところ|だ'], ['勉強するとか', '勉強|する|とか'], ['行ったわけない', '行っ|た|わけ|ない'],
    ['連れてきたいし', '連れ|て|き|たい|し'], ['恋してる', '恋|し|てる'], ['恋しくて', '恋しく|て'], ['それについて話す', 'それ|について|話す'], ['いいってもんじゃない', 'いい|って|もん|じゃ|ない'],
  ])('is not cut into rare words in %s', async (line, want) => { expect(await cut(line)).toBe(want) })
  it('leaves the real words alone', async () => {
    expect(await cut('すると彼が来た')).toMatch(/^すると\|/)
    expect(await cut('足がいたんだ')).toContain('いたん')
    expect(await cut('ばいいん')).toBe('ばいいん')
    expect(await cut('もんじゃを食べる')).toMatch(/^もんじゃ\|/)
  })
  it('keeps the place of every word', async () => {
    const line = analyzeLine('連れてくればいいんだ', await textTools())
    expect(line.tokens.map((t) => t.surface).join('')).toBe(line.text)
    expect(line.tokens.every((t) => t.reading)).toBe(true)
  })
})

describe('words in kana', () => {
  it('says when the kanji are only a guess', () => {
    expect(index.entry({ surface: 'ばいいん' })).toMatchObject({ guess: true })
    for (const w of ['はし', 'こうえん']) expect(index.entry({ surface: w })).toMatchObject({ guess: true })
    expect(index.entry({ surface: 'きる', pos: '動詞' })).toMatchObject({ guess: true })
    for (const w of ['いく', 'わたし', 'ひと', 'いい', 'いま', 'かばん', '鞄', '売淫', 'カメラ']) expect(index.entry({ surface: w })?.guess).toBeUndefined()
    expect(index.entry({ surface: 'たべ', lemma: 'たべる', reading: 'たべ', pos: '動詞' })?.guess).toBeUndefined()
  })
})
