import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { targetMap, trim } from '../../src/engine/text/dict'
import { WordIndex } from '../../src/engine/text/lookup'
import { scanLine } from '../../src/engine/text/scan'
import { readBuf, textTools } from './helpers'

const file = (n: string) => gunzipSync(Buffer.from(readBuf(`public/dict/${n}.txt.gz`))).toString('utf8')
const index = new WordIndex(file('accents'), file('meanings'))
/** the words offered when the pointer is on this character */
const known = async (line: string, on: string) => (await at(line, on)).filter((w) => w.entry)
const at = async (line: string, on: string) => scanLine(analyzeLine(line, await textTools()), line.indexOf(on), index)

describe('the words under the pointer', () => {
  it('finds a word under its dictionary form, with its endings marked', async () => {
    const line = '昨日の夜は食べました。'
    const [first] = await known(line, '食')
    expect(first.word).toBe('食べる')
    expect(line.slice(first.from, first.to)).toBe('食べました')
    expect((await known(line, 'し'))[0].word).toBe('食べる')
  })
  it('offers the word inside a longer one, and its kanji', async () => {
    const words = await at('日本語能力試験の勉強', '能')
    expect(words.find((w) => w.entry)?.word).toBe('能力')
    expect(words.map((w) => w.word)).toEqual(expect.arrayContaining(['日本語能力試験', '能力', '能']))
  })
  it('opens the word and not a rare one that is written like it with its particle', async () => {
    const first = async (line: string, on: string) => (await known(line, on))[0].word
    expect(await first('今日はいい天気ですね。', '今')).toBe('今日')
    expect((await known('今日はいい天気ですね。', '今')).map((w) => w.word)).toContain('今日は')
    expect(await first('本の表紙がきれいだ。', '本')).toBe('本')
    expect(await first('寝る時に読む。', '時')).toBe('時')
    expect(await first('彼の名前は？', '彼')).toBe('彼')
    // These are words of their own.
    expect(await first('実は知らない。', '実')).toBe('実は')
    expect(await first('次に行こう。', '次')).toBe('次に')
  })
  it('takes が for the particle and not for a moth', async () => {
    expect((await at('雨が降る', 'が')).map((w) => w.entry?.word.word)).not.toContain('蛾')
  })
  it('still has the word itself in the middle of a long line', async () => {
    const line = '私達は今日中学校前駅南口広場新設記念行事案内図作成委員会議事録確認作業中食べ始める人達全員集合時間変更連絡済'
    for (const c of ['口', '図', '食', '全']) expect((await at(line, c)).some((w) => w.from <= line.indexOf(c) && w.to > line.indexOf(c) && w.entry), c).toBe(true)
  })
  it('marks the word itself, also when no dictionary has it', async () => {
    const whole = async (line: string, on: string) => (await at(line, on)).filter((w) => w.whole).map((w) => [w.word, !!w.entry])
    expect(await whole('藤沢で傘を買う。', '沢')).toEqual([['藤沢', false]])
    expect(await whole('藤沢で傘を買う。', '傘')).toEqual([['傘', true]])
    expect(await whole('藤沢で傘を買う。', 'を')).toEqual([])
  })
  it('opens the verb and not another word that is written like its て form', async () => {
    for (const [line, on, verb, other] of [['雨が降っている。', '降', '降る', '下って'], ['肉を並べて焼く。', '並', '並べる', '並べて'], ['鳥が飛んでいる。', '飛', '飛ぶ', '飛んで']]) {
      const words = (await known(line, on)).map((w) => w.word)
      expect(words[0], line).toBe(verb)
      expect((await known(line, on))[0].entry?.word.word).not.toBe(other)
    }
    // A phrase that is more than one form of one verb still comes first.
    expect((await known('気に入っている。', '入'))[0].word).toBe('気に入る')
  })
  it('has nothing for a full stop', async () => { expect(await at('雨が降る。', '。')).toEqual([]) })
})

describe('the word files in memory', () => {
  it('lose the padding but keep the end of the last text', () => {
    const b = new Uint8Array(100)
    b.set([1, 2, 3, 0, 5])
    expect([...trim(b.buffer)]).toEqual([1, 2, 3, 0, 5, ...Array<number>(19).fill(0)])
    expect(trim(new Uint8Array([7, 7]).buffer)).toHaveLength(2)
  })
  it('say which words start at a place', () => {
    const map = targetMap(Int32Array.from([2, 5, 2, 50, 60, 9, 1, 70, 0, 0]))
    expect([...map[5]!]).toEqual([50, 60])
    expect([...map[9]!]).toEqual([70])
    expect([map[0], map[6], map[1000]]).toEqual([undefined, undefined, undefined])
  })
})
