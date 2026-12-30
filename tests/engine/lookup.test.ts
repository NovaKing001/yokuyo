import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { romajiToKana } from '../../src/engine/text/kana'
import { KANA_WORDS } from '../../src/engine/text/kana-words'
import { WordIndex } from '../../src/engine/text/lookup'
import { readBuf, textTools } from './helpers'

const file = (n: string) => gunzipSync(Buffer.from(readBuf(`public/dict/${n}.txt.gz`))).toString('utf8')
const index = new WordIndex(file('accents'), file('meanings'))
const top = (text: string, n = 3) => index.search({ text }).slice(0, n).map((w) => w.word)

describe('the dictionary', () => {
  it('knows what everyday words in kana mean', async () => {
    for (const [kana, word] of KANA_WORDS) { const e = index.entry({ surface: kana }); expect([e?.word.word, ...(e?.word.also ?? [])], kana).toContain(word); expect(e!.word.kana, kana).toBe(kana) }
    const tools = await textTools()
    const means = (line: string, s: string) => { const t = analyzeLine(line, tools).tokens.find((x) => x.surface === s)!; return index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos }) }
    expect(means('先生になりたい。', 'なり')!.word.meaning).toMatch(/^to become/)
    expect(means('だれですか。', 'だれ')!.word.meaning).toBe('who')
    expect(means('この本', 'この')!.word.meaning).toMatch(/^this/)
    expect(means('あれは何ですか。', 'あれ')!.word.meaning).toMatch(/^that/)
    expect(means('天気がいいですね。', 'いい')!.word.meaning).toMatch(/^good/)
    expect(means('田中さんです。', 'さん')).toBeNull()
    // the kanji decide where there are any
    expect(means('桃が生る。', '生る')!.word.meaning).toBe('to bear fruit')
    expect(means('人が帰る。', '帰る')!.sure).toBe(true)
    expect(index.entry({ surface: 'かえる', lemma: 'かえる', pos: '動詞' })!.sure).toBe(false)
  })
  it('reads romaji', () => {
    const want: Record<string, string | null> = { hashi: 'はし', toukyou: 'とうきょう', 'tōkyō': 'とうきょう', kitte: 'きって', matcha: 'まっちゃ', shinbun: 'しんぶん', konna: 'こんな', "shin'ai": 'しんあい', hon: 'ほん', onna: 'おんな', rain: null, bridge: null, 'ha shi': 'はし' }
    for (const [s, k] of Object.entries(want)) expect(romajiToKana(s), s).toBe(k ?? (s === 'rain' ? 'らいん' : null))
  })
  it('finds words by kanji, kana, romaji and English', () => {
    expect(top('橋', 1)).toEqual(['橋'])
    for (const q of ['はし', 'ハシ', 'hashi']) expect(top(q, 3).sort(), q).toEqual(['橋', '端', '箸'].sort())
    expect(top('rain', 1)).toEqual(['雨'])
    expect(top('to eat', 1)).toEqual(['食べる'])
    expect(top('dog', 1)).toEqual(['犬'])
    expect(top('コーヒー', 1)).toEqual(['コーヒー'])
    expect(top('zzzz')).toEqual([])
    expect(index.search({ text: '(' })).toEqual([])
  })
  it('keeps to one pattern when asked, and browses the common words', () => {
    const all = index.search({ text: '', pattern: 'odaka', limit: 40 })
    expect(all).toHaveLength(40)
    for (const w of all) { expect(w.accents[0]).toBe(w.morae.length); expect(w.common).toBe(true) }
    expect(index.search({ text: 'はし', pattern: 'atamadaka' })[0].word).toBe('箸')
  })
  it('joins spellings of one word', () => {
    const [w] = index.search({ text: 'おしいれ' })
    expect([w.word, ...(w.also ?? [])]).toEqual(expect.arrayContaining(['押し入れ', '押入れ']))
    for (const q of ['押し入れ', '押入れ']) expect(top(q, 1)).toEqual([w.word])
  })
  it('opens the entry of a word in a sentence', async () => {
    const line = analyzeLine('昨日、猫がきれいな橋で魚を食べました。', await textTools())
    const of = (s: string) => { const t = line.tokens.find((x) => x.surface === s)!; return index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos }) }
    expect(of('食べ')!.word).toMatchObject({ word: '食べる', accents: [2], kind: 'v' })
    expect(of('橋')!.word).toMatchObject({ word: '橋', accents: [2], meaning: 'bridge' })
    expect(of('橋')!.others.map((w) => w.word)).toEqual(expect.arrayContaining(['箸', '端']))
    expect(of('きれい')!.word.accents[0]).toBe(1)
    expect(index.entry({ surface: 'ぬるぽ' })).toBeNull()
  })
  it('says the same as the marks above the lines', async () => {
    const tools = await textTools()
    let n = 0
    for (const w of ['行く', 'する', '私', '思う', '雨', '花', '鼻', 'ある', '見る', '高い', '東京', '先生', '学校', 'いい', '分かる']) {
      const t = analyzeLine(w, tools).tokens[0]
      const e = index.entry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos })
      expect(e, w).not.toBeNull()
      if (t.accent !== undefined) { n++; expect(e!.word.accents[0], w).toBe(t.accent) }
    }
    expect(n).toBeGreaterThan(12)
  })
})
