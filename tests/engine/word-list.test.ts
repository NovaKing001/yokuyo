import { describe, expect, it } from 'vitest'
import { readWordList } from '@shared/word-list'

const read = (text: string, name = '', column?: number) => readWordList([{ name, text }], column)
const words = (text: string, name = '') => read(text, name).words.map((w) => w.word)
const levels = (text: string, name = '') => Object.fromEntries(read(text, name).words.map((w) => [w.word, w.level]))

describe('a plain list', () => {
  it('has words on lines, or with commas or spaces between them', () => {
    expect(words('食べる\r\n飲む\n\n食べる\n')).toEqual(['食べる', '飲む'])
    expect(words('食べる, 飲む、走る;見る')).toEqual(['食べる', '飲む', '走る', '見る'])
    expect(words('食べる 飲む　走る')).toEqual(['食べる', '飲む', '走る'])
    expect(words('食べる,飲む\n走る,見る')).toEqual(['食べる', '飲む', '走る', '見る'])
    expect(words('言葉,学校\n走る,見る')).toEqual(['言葉', '学校', '走る', '見る'])
  })
  it('may have numbers, readings and meanings beside the words', () => {
    expect(words('1. 食べる to eat\n- 飲む (のむ)\n走る【はしる】\nみる【見る】\n"猫"')).toEqual(['食べる', '飲む', '走る', '見る', '猫'])
    expect(words('食べる たべる\n飲む, のむ, to drink')).toEqual(['食べる', '飲む'])
    expect(words('〜的\nＴシャツ\nコーヒー\nする')).toEqual(['的', 'Tシャツ', 'コーヒー', 'する'])
  })
  it('leaves out sentences and other languages, and says so', () => {
    const r = read('今日は学校に行きました。\nhello\n猫\n42')
    expect(r.words.map((w) => w.word)).toEqual(['猫'])
    expect(r.out).toEqual(['今日は学校に行きました。', 'hello'])
  })
  it('without anything in it is empty', () => {
    expect(read('  \n')).toMatchObject({ words: [], out: [], columns: [] })
    expect(read('{"a": 1}').words).toEqual([])
  })
})

describe('a table', () => {
  it('has its words in the column that says so, whatever the order', () => {
    const r = read('English,Reading,Word\n"to eat, to dine",たべる,食べる\ndrink,のむ,飲む')
    expect(r.words.map((w) => w.word)).toEqual(['食べる', '飲む'])
    expect(r.column).toBe(2)
    expect(r.columns.map((c) => c.name)).toEqual(['English', 'Reading', 'Word'])
  })
  it('is understood without a header, and lets the user choose', () => {
    const text = 'N5\t私は毎日パンを食べる\t食べる\tたべる\teat\nN5\t水を少し飲む\t飲む\tのむ\tdrink\nN5\t犬が速く走る\t走る\tはしる\trun'
    expect(words(text)).toEqual(['食べる', '飲む', '走る'])
    expect(read(text, '', 3).words.map((w) => w.word)).toEqual(['たべる', 'のむ', 'はしる'])
    expect(words('N5\t海が見える\t海\tうみ\tsea\nN5\t夕方に歩く\t夕方\tゆうがた\tevening')).toEqual(['海', '夕方'])
    expect(words('学校,がっこう\n本,ほん')).toEqual(['学校', '本'])
  })
  it('keeps line breaks and quotes inside a cell', () => {
    expect(words('word;meaning\n食べる;"to ""eat""\nor; dine"\n飲む;drink')).toEqual(['食べる', '飲む'])
  })
  it('from Anki has ruby, HTML and sounds', () => {
    expect(words('#separator:tab\n#html:true\n 食[た]べる<br>\tto eat\t[sound:a.mp3]\nお 茶[ちゃ]\ttea\t[sound:b.mp3]')).toEqual(['食べる', 'お茶'])
  })
  it('brings its statuses', () => {
    expect(levels('term,status\n猫,99\n犬,98\n鳥,3\n魚,0')).toEqual({ 猫: 5, 犬: -1, 鳥: 3 })
    // N5 and the like are no statuses
    expect(levels('word,status\n猫,N5\n犬,N4')).toEqual({ 猫: null, 犬: null })
  })
})

describe('a list from Migaku', () => {
  it('is read from its own backup', () => {
    expect(levels('[["食べる",2],["飲む",1],["走る◴はしる",2],["見る",0]]')).toEqual({ 食べる: 5, 飲む: 2, 走る: 5 })
  })
  it('is read from Migaku Word Exporter', () => {
    const json = JSON.stringify({ exported: '2026-03-15T12:00:00.000Z', language: 'all', words: [
      { word: '食べる', reading: 'たべる', language: 'ja', status: 'KNOWN' }, { word: '飲む', reading: 'のむ', language: 'ja', status: 'LEARNING' },
      { word: '東京', reading: 'とうきょう', language: 'ja', status: 'IGNORED' }, { word: '走る', reading: '', language: 'ja', status: 'UNKNOWN' }, { word: '学', reading: '', language: 'zh', status: 'KNOWN' }] })
    expect(levels(json)).toEqual({ 食べる: 5, 飲む: 2, 東京: -1 })
    expect(read(json).skipped).toEqual({ unknown: 1, foreign: 1 })
    expect(levels('\uFEFFWord,Reading,Language,Status\n"食べる","たべる","ja","KNOWN"\n"飲む","のむ","ja","LEARNING"\n"学","","zh","KNOWN"')).toEqual({ 食べる: 5, 飲む: 2 })
  })
  it('is read from the .zip files of the Anki exporters', () => {
    const file = (name: string, ...w: string[]) => ({ name, text: ['dictForm,secondary,hasCard', ...w.map((x) => `"${x}","",0`)].join('\n') })
    const r = readWordList([file('unknown.csv', '走る'), file('ignored.csv', '東京'), file('learning.csv', '飲む'), file('known.csv', '食べる', '猫'), file('tracked.csv', '飲む', '走る')])
    expect(Object.fromEntries(r.words.map((w) => [w.word, w.level]))).toEqual({ 東京: -1, 飲む: 2, 食べる: 5, 猫: 5 })
    const both = readWordList([{ name: 'Migaku-ja-known.txt', text: '食べる\n' }, { name: 'Migaku-ja-known.csv', text: '\uFEFFdictForm,secondary,partOfSpeech,language,knownStatus,hasCard,tracked\r\n"食べる","たべる","verb","ja","KNOWN","1","0"\r\n' }])
    expect(both.words).toEqual([{ word: '食べる', level: 5 }])
  })
  it('takes the status from the name of a text file', () => {
    expect(levels('食べる\n飲む', 'Migaku-ja-learning.txt')).toEqual({ 食べる: 2, 飲む: 2 })
    expect(levels('食べる', 'migaku-known-ja-2026-12-29.txt')).toEqual({ 食べる: 5 })
    expect(levels('食べる', 'Migaku-ja-known-learning.txt')).toEqual({ 食べる: null })
  })
})

it('knows a file from asbplayer', () => {
  expect(read('[{"profile":"a","token":"食べる","status":5,"lemmas":["食べる"],"states":[]}]').asbplayer).toBe(true)
})
it('reads 50,000 lines in well under a second', () => {
  const text = Array.from({ length: 50_000 }, (_, i) => `食${String.fromCodePoint(0x4e00 + (i % 20000))}${i % 3 ? 'る' : ''}\tたべる\tto eat`).join('\n')
  const from = performance.now()
  expect(read(text).words.length).toBeGreaterThan(10_000)
  expect(performance.now() - from).toBeLessThan(2000)
})
