import { describe, expect, it } from 'vitest'
import gold from './accent-gold.json'
import { analyzeLine } from '../../src/engine/text/analyze'
import { splitMorae, toRomaji } from '../../src/engine/text/kana'
import { numberToKana, withCounter } from '../../src/engine/text/numbers'
import { textTools } from './helpers'

const line = async (s: string) => analyzeLine(s, await textTools())
const ruby = async (s: string) => (await line(s)).tokens.map((t) => t.furigana.map((f) => (f.ruby ? `${f.text}(${f.ruby})` : f.text)).join('')).join('')
const kana = async (s: string) => (await line(s)).morae.map((m) => m.kana).join('')
const levels = async (s: string) => (await line(s)).morae.map((m) => (m.high === undefined ? '?' : m.high ? 'H' : 'L')).join('')

describe('text', () => {
  it('splits morae', () => {
    expect(splitMorae('きょうがっこうでコーヒー')).toEqual(['きょ', 'う', 'が', 'っ', 'こ', 'う', 'で', 'コ', 'ー', 'ヒ', 'ー'])
    expect(splitMorae('ティファニーなぁ')).toEqual(['ティ', 'ファ', 'ニ', 'ー', 'な', 'ぁ'])
  })
  it('puts ruby over kanji only', async () => {
    expect(await ruby('食べる')).toBe('食(た)べる')
    expect(await ruby('思い出')).toBe('思(おも)い出(で)')
    expect(await ruby('お茶を飲み込んだ。')).toBe('お茶(ちゃ)を飲(の)み込(こ)んだ。')
    expect(await ruby('日本人と図書館')).toBe('日本人(にほんじん)と図書館(としょかん)')
    expect(await ruby('昔々')).toBe('昔々(むかしむかし)')
  })
  it('writes particles as they sound, and shows them as written', async () => {
    expect(await kana('私は学校へ本を')).toBe('わたしわがっこうえほんお')
    expect((await line('私は')).tokens[1].furigana).toEqual([{ text: 'は' }])
    expect(await kana('こんにちは')).toBe('こんにちわ')
    expect(await kana('母は花が')).toBe('ははわはなが')
  })
  it('reads numbers with counters', async () => {
    expect(await kana('3時15分')).toBe('さんじじゅうごふん')
    expect(await kana('1,234円')).toBe('せんにひゃくさんじゅうよえん')
    expect(await kana('2024年4月9日')).toBe('にせんにじゅうよねんしがつここのか')
    expect(numberToKana('10000')).toBe('いちまん'); expect(numberToKana('3.5')).toBe('さんてんご'); expect(numberToKana('007')).toBe('ぜろぜろなな')
    expect(withCounter('8', '回', 'カイ')).toBe('はっかい'); expect(withCounter('三', '本', 'ホン')).toBe('さんぼん'); expect(withCounter('20', '日', 'ニチ')).toBe('はつか')
  })
  it('reads digits mixed with 千, 万 and 億', async () => {
    const want: Record<string, string> = {
      '1万': 'いちまん', '１万': 'いちまん', '10万': 'じゅうまん', '3千': 'さんぜん', '1億': 'いちおく', '2万5千': 'にまんごせん', '1万5,000': 'いちまんごせん', '100万': 'ひゃくまん', '1兆': 'いっちょう',
      '1千': 'いっせん', '1千万': 'いっせんまん', '一千': 'いっせん', '2万1千': 'にまんいっせん', '1000': 'せん', '千': 'せん', '11000': 'いちまんせん',
      '1.5万': 'いってんごまん', '2.5億': 'にてんごおく', '1.5': 'いってんご', '0.5': 'ぜろてんご', '0': 'ぜろ', '8,800': 'はっせんはっぴゃく', '2024': 'にせんにじゅうよん',
    }
    for (const [s, k] of Object.entries(want)) expect(numberToKana(s), s).toBe(k)
    const lines: Record<string, string> = { '1万円しません': 'いちまんえんしません', '１万円': 'いちまんえん', '3万人': 'さんまんにん', '1千円': 'いっせんえん', '千円': 'せんえん', '2万5千円': 'にまんごせんえん', '1.5万円': 'いってんごまんえん', '1億円': 'いちおくえん', '3千本': 'さんぜんぼん', '10万回': 'じゅうまんかい' }
    for (const [s, k] of Object.entries(lines)) expect(await kana(s), s).toBe(k)
  })
  it('survives anything', async () => {
    for (const s of ['', ' ', '\n', '😀', '♪〜 (笑) ... --- ★', 'ｱｲｳ', 'YouTubeのAPIとWi-Fi', '鬱蒼とした森', '「え？」\n「うん」', '100%OFF!!', '𠮷野家', 'っ', 'ーー', 'a'.repeat(300)]) {
      const l = await line(s)
      expect(l.tokens.map((t) => t.surface).join('')).toBe(s)
      expect(l.tokens.reduce((n, t) => n + t.moraCount, 0)).toBe(l.morae.length)
      l.tokens.forEach((t) => expect(t.furigana.map((f) => f.text).join('')).toBe(t.surface))
    }
    expect(await kana('(笑)、。！')).toBe('')
  })
  it('knows accents, also of inflected words and compounds', async () => {
    expect(await levels('雨が')).toBe('HLL'); expect(await levels('飴が')).toBe('LHH'); expect(await levels('橋が')).toBe('LHL'); expect(await levels('箸が')).toBe('HLL')
    expect(await levels('食べます')).toBe('LHHL'); expect(await levels('食べて')).toBe('HLL'); expect(await levels('食べない')).toBe('LHLL'); expect(await levels('食べる')).toBe('LHL')
    expect(await levels('遊びます')).toBe('LHHHL'); expect(await levels('遊んで')).toBe('LHHH'); expect(await levels('話した')).toBe('LHLL'); expect(await levels('帰って')).toBe('HLLL')
    expect(await levels('日本語の')).toBe('LHHHH'); expect(await levels('赤かった')).toBe('LHLLL'); expect(await levels('食べられない')).toBe('LHHHLL')
    expect((await line('雨が')).morae.map((m) => !!m.dropAfter)).toEqual([true, false, false])
  })
  it('agrees with pyopenjtalk-plus on everyday sentences', async () => {
    let known = 0, same = 0, all = 0
    for (const g of gold as unknown as { text: string; morae: [string, string][] }[]) {
      const m = (await line(g.text)).morae
      expect(m.length, g.text).toBe(g.morae.length)
      m.forEach((x, i) => { all++; if (x.high !== undefined) { known++; if (x.high === (g.morae[i][1] === 'H')) same++ } })
    }
    expect(known / all).toBeGreaterThan(0.94); expect(same / known).toBeGreaterThan(0.97)
  })
  it('writes Hepburn', () => {
    expect(toRomaji('きょうはがっこうでまっちゃ')).toBe('kyouhagakkoudematcha')
    expect(toRomaji('コーヒー')).toBe('kōhī'); expect(toRomaji('しんあい')).toBe("shin'ai"); expect(toRomaji('ティッシュ')).toBe('tisshu'); expect(toRomaji('ふじつ')).toBe('fujitsu')
  })
})
