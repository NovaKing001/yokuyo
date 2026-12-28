import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { VoicePhrase, VoiceSentence } from '@shared/types'
import { saidPhrase } from '@shared/voices'
import { disputes, writeInKana } from '@/lib/disagree'
import { keepAccents } from '@/say/SayPage'
import { analyzeLine } from '../../src/engine/text/analyze'
import { WordIndex } from '../../src/engine/text/lookup'
import { asSaid } from '../../src/engine/text/said'
import { textTools } from '../engine/helpers'

const dict = (n: string) => gunzipSync(readFileSync(`public/dict/${n}.txt.gz`)).toString('utf8')
const index = new WordIndex(dict('accents'), dict('meanings'))
/** "ニ ホ\ ン ジ ン" is a phrase that falls after ホ */
const phrase = (s: string): VoicePhrase => {
  const morae = s.split(' '), at = morae.findIndex((m) => m.endsWith('\\'))
  return { morae: morae.map((m) => m.replace('\\', '')), accent: at < 0 ? morae.length : at + 1 }
}
const check = async (text: string, ...said: string[]) => {
  const phrases = said.map(phrase), book = analyzeLine(text, await textTools())
  const voice = asSaid(book, phrases.flatMap((p) => saidPhrase(p.morae, p.accent)))
  return disputes(book, voice, phrases, phrases.map((p) => p.accent), async (t, reading) => index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading, pos: t.pos }))
}

describe('where the dictionary disagrees with the voice', () => {
  it('finds other readings', async () => {
    expect(await check('お名前は何ですか。', 'オ ナ\\ マ エ ワ', 'ナ\\ ニ デ ス カ')).toEqual([expect.objectContaining({ kind: 'reading', word: '何', voice: 'なに', book: 'なん', both: false })])
    expect(await check('日本人です。', 'ニ ッ ポ ン\\ ジ ン デ ス')).toEqual([expect.objectContaining({ kind: 'reading', word: '日本人', voice: 'にっぽんじん', book: 'にほんじん' })])
    expect(await check('明日は休みです。', 'ア ス\\ ワ', 'ヤ ス ミ\\ デ ス')).toEqual([expect.objectContaining({ word: '明日', book: 'あした', both: true })])
  })
  it('finds other accents, and says where the pitch should fall', async () => {
    expect(await check('雨が降る。', 'ア メ ガ', 'フ\\ ル')).toEqual([{ kind: 'accent', token: 0, word: '雨', phrase: 0, accent: 1, marks: 'ア＼メガ' }])
    expect(await check('飴が好き。', 'ア\\ メ ガ', 'ス キ\\')).toEqual([expect.objectContaining({ word: '飴', accent: 3, marks: 'アメガ' })])
  })
  it('says nothing where the voice is right, or both are', async () => {
    expect(await check('雨が降る。', 'ア\\ メ ガ', 'フ\\ ル')).toEqual([])
    // えいが is said both ways
    for (const eiga of ['エ\\ イ ガ オ', 'エ イ ガ オ']) expect(await check('映画を見た。', eiga, 'ミ\\ タ')).toEqual([])
    // Nothing follows, or a の that takes the fall away
    expect(await check('橋。', 'ハ シ')).toEqual([])
    expect(await check('橋の上。', 'ハ シ ノ', 'ウ エ')).toEqual([])
    // Verbs and compounds are left alone
    expect(await check('ご飯を食べている。', 'ゴ\\ ハ ン オ', 'タ ベ\\ テ イ ル')).toEqual([])
  })
  it('writes only the word that was meant in kana', async () => {
    const text = '何がいい？ お名前は何ですか。', parts = ['何がいい？', 'お名前は何ですか。'], line = analyzeLine(parts[1], await textTools())
    const at = line.tokens.findIndex((t) => t.surface === '何')
    expect(writeInKana(text, parts, 1, line, at, 'なん')).toBe('何がいい？ お名前はなんですか。')
    expect(writeInKana('別の文', parts, 1, line, at, 'なん')).toBeNull()
  })
})

it('accents that were moved stay with their words while the text changes', () => {
  const s = (...p: string[]): VoiceSentence => ({ text: '', phrases: p.map(phrase) })
  const before = [s('ア\\ メ ガ', 'フ\\ ル')]
  // 雨が was moved, 降る was not
  expect(keepAccents(before, [[3, 1]], [s('キョ\\ オ ワ'), s('ア\\ メ ガ', 'フ ル')])).toEqual([[1], [3, 2]])
  expect(keepAccents(before, [[3, 1]], [s('ア\\ メ モ')])).toEqual([[1]])
})
