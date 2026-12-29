import { describe, expect, it } from 'vitest'
import { cleanCueText, decodeText, guessLang, langFromFilename, normaliseLang, parseSubtitles, readSubtitles, srtName, toSrt } from '../../src/main/subtitles'

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)
const read = (s: string, name: string) => readSubtitles(utf8(s), name)
const SRT = `1
00:00:01,000 --> 00:00:02,500
（太郎）おはよう。

2
00:00:03,000 --> 00:00:04,000
（ドアの音）

3
00:00:04,500 --> 00:00:06,000
<i>元気</i>ですか？
{\\an8}はい

4
0:00:07.000 --> 0:00:08.000
♪～
`

describe('SRT', () => {
  it('reads cues, drops sounds and labels', () => {
    expect(read(SRT, 'a.srt')).toEqual([
      { id: 'c1000', start: 1, end: 2.5, text: 'おはよう。' },
      { id: 'c4500', start: 4.5, end: 6, text: '元気ですか？\nはい' },
    ])
  })
  it('copes with CRLF, a missing number, blank lines in a cue and a spoken number', () => {
    const cues = read('00:00:01,000 --> 00:00:02,000\r\nいち\r\n\r\nに\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n3\r\n00:00:05,000 --> 00:00:06,000\r\nおわり', 'a.srt')
    expect(cues.map((c) => c.text)).toEqual(['いち\nに', '3', 'おわり'])
  })
  it('clips overlaps, joins simultaneous cues, merges repeats', () => {
    const cues = read(
      ['00:00:01,000 --> 00:00:03,000\nあ', '00:00:02,000 --> 00:00:04,000\nい', '00:00:05,000 --> 00:00:06,000\nう', '00:00:05,000 --> 00:00:06,000\nえ', '00:00:07,000 --> 00:00:08,000\nお', '00:00:08,000 --> 00:00:09,000\nお'].join('\n\n'),
      'a.srt',
    )
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([[1, 2, 'あ'], [2, 4, 'い'], [5, 6, 'う\nえ'], [7, 9, 'お']])
  })
})

describe('encodings', () => {
  // おはよう、元気ですか。 in each
  const sjis = [0x82, 0xa8, 0x82, 0xcd, 0x82, 0xe6, 0x82, 0xa4, 0x81, 0x41, 0x8c, 0xb3, 0x8b, 0x43, 0x82, 0xc5, 0x82, 0xb7, 0x82, 0xa9, 0x81, 0x42]
  const euc = [0xa4, 0xaa, 0xa4, 0xcf, 0xa4, 0xe8, 0xa4, 0xa6, 0xa1, 0xa2, 0xb8, 0xb5, 0xb5, 0xa4, 0xa4, 0xc7, 0xa4, 0xb9, 0xa4, 0xab, 0xa1, 0xa3]
  const text = 'おはよう、元気ですか。'
  const utf16 = (le: boolean, bom: boolean, s: string): Uint8Array => {
    const out = bom ? [le ? 0xff : 0xfe, le ? 0xfe : 0xff] : []
    for (let i = 0; i < s.length; i++) out.push(...(le ? [s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8] : [s.charCodeAt(i) >> 8, s.charCodeAt(i) & 255]))
    return new Uint8Array(out)
  }
  it('finds the right one', () => {
    expect(decodeText(new Uint8Array(sjis))).toBe(text)
    expect(decodeText(new Uint8Array(euc))).toBe(text)
    expect(decodeText(utf8(text))).toBe(text)
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(text)]))).toBe(text)
    expect(decodeText(utf16(true, true, text))).toBe(text)
    expect(decodeText(utf16(false, true, text))).toBe(text)
    expect(decodeText(utf16(true, false, `1\n00:00:01,000 --> 00:00:02,000\n${text}`))).toContain(text)
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café')
  })
})

describe('VTT', () => {
  it('skips notes and styles, strips tags, ruby and entities', () => {
    const cues = read(
      `WEBVTT - title

STYLE
::cue { color: red }

NOTE a comment
00:00:99

intro
00:01.000 --> 00:02.000 align:start position:0%
<v 先生><c.yellow><ruby>漢字<rt>かんじ</rt></ruby>です &amp; ね</c></v>

01:00:01.000 --> 01:00:02.000
蘇我(そが)さん
`,
      'a.vtt',
    )
    expect(cues.map((c) => [c.start, c.text])).toEqual([[1, '漢字です & ね'], [3601, '蘇我さん']])
  })
  it("unrolls YouTube's scrolling automatic captions and keeps word times", () => {
    const cues = read(
      `WEBVTT
Kind: captions
Language: ja

00:00:00.480 --> 00:00:02.500 align:start position:0%
 
今日<00:00:00.800><c>は</c><00:00:01.100><c>いい</c><00:00:01.500><c>天気</c>

00:00:02.500 --> 00:00:02.510 align:start position:0%
今日はいい天気
 

00:00:02.510 --> 00:00:04.500 align:start position:0%
今日はいい天気
です<00:00:02.900><c>ね</c>

00:00:04.500 --> 00:00:04.510 align:start position:0%
ですね
 

00:00:08.000 --> 00:00:09.500 align:start position:0%
ですね
散歩<00:00:08.600><c>しよう</c>
`,
      'v.ja.vtt',
    )
    expect(cues.map((c) => c.text)).toEqual(['今日はいい天気ですね', '散歩しよう'])
    expect(cues[0].words?.map((w) => w.text)).toEqual(['今日', 'は', 'いい', '天気', 'です', 'ね'])
    expect(cues[0].words?.[3].start).toBe(1.5)
  })
})

describe('ASS', () => {
  const ass = (lines: string[]): string => `[Script Info]\nTitle: x\n[V4+ Styles]\nFormat: Name\nStyle: Default\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.join('\n')}`
  it('strips overrides and drawings, skips comments, signs and layer copies', () => {
    const cues = read(
      ass([
        'Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}そう、{\\i0}行こう\\Nか, ね',
        'Dialogue: 1,0:00:01.00,0:00:02.50,Default,,0,0,0,,そう、行こう\\Nか, ね',
        'Comment: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,メモ',
        'Dialogue: 0,0:00:03.00,0:00:04.00,Signs,,0,0,0,,駅',
        'Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,{\\pos(10,20)}看板の字',
        'Dialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 0{\\p0}',
        'Dialogue: 0,0:00:07.00,0:00:08.00,Rubi,,0,0,0,,かんじ',
        'Dialogue: 0,0:00:08.00,0:00:09.00,Default,,0,0,0,,またね',
        'Dialogue: 0,0:00:09.00,0:00:10.00,Default,,0,0,0,,じゃあ',
      ]),
      'a.ass',
    )
    expect(cues.map((c) => c.text)).toEqual(['そう、行こう\nか, ね', 'またね', 'じゃあ'])
  })
  it('keeps lines when every one of them is placed, as in converted TV captions', () => {
    const cues = read(ass(['Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\pos(1,2)}一つ', 'Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,{\\pos(1,2)}二つ']), 'a.ass')
    expect(cues).toHaveLength(2)
  })
  it('turns \\k into word times', () => {
    const [cue] = read(ass(['Dialogue: 0,0:00:10.00,0:00:12.00,Default,,0,0,0,,{\\k50}さ{\\kf30}く{\\K70\\fad(1,2)}ら']), 'a.ass')
    expect(cue.text).toBe('さくら')
    expect(cue.words).toEqual([{ text: 'さ', start: 10, end: 10.5 }, { text: 'く', start: 10.5, end: 10.8 }, { text: 'ら', start: 10.8, end: 11.5 }])
  })
})

describe('json3', () => {
  const event = (t: number, d: number, segs: [string, number][], extra = {}) => ({ tStartMs: t, dDurationMs: d, wWinId: 1, ...extra, segs: segs.map(([utf8, tOffsetMs]) => (tOffsetMs ? { utf8, tOffsetMs, acAsrConf: 0 } : { utf8, acAsrConf: 0 })) })
  const auto = JSON.stringify({
    wireMagic: 'pb3',
    events: [
      { tStartMs: 0, dDurationMs: 60000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 },
      event(0, 1500, [['[音楽]', 0]]),
      event(2000, 4000, [['今日', 0], ['は', 300], ['とても', 500], ['いい', 900], ['天気', 1300], ['です', 1800]]),
      event(4100, 1900, [['\n', 0]], { aAppend: 1 }),
      event(4110, 5000, [['ね', 0], ['散歩', 2500], ['に', 2900], ['行き', 3100], ['ましょう', 3500]]),
    ],
  })
  it('rebuilds phrases at pauses, with word times', () => {
    const cues = read(auto, 'v.ja.json3')
    expect(cues.map((c) => c.text)).toEqual(['今日はとてもいい天気ですね', '散歩に行きましょう'])
    expect(cues[0].start).toBe(2)
    expect(cues[0].end).toBeLessThanOrEqual(cues[1].start)
    expect(cues[1].words?.[0]).toMatchObject({ text: '散歩', start: 6.61 })
    expect(cues[1].words?.at(-1)?.end).toBeLessThan(9.2)
  })
  it('keeps every phrase of a long monologue short and in order', () => {
    const words = Array.from({ length: 200 }, (_, i) => event(i * 400, 400, [[i % 9 === 8 ? 'です' : 'ことば', 0], ['の', 200]]))
    const cues = read(JSON.stringify({ events: words }), 'v.json3')
    expect(cues.length).toBeGreaterThan(10)
    for (const [i, c] of cues.entries()) {
      expect(c.end - c.start).toBeLessThanOrEqual(7.2)
      expect(c.end - c.start).toBeGreaterThan(1.4)
      if (i) expect(c.start).toBeGreaterThanOrEqual(cues[i - 1].end - 0.001)
    }
    expect(cues.map((c) => c.text).join('')).toBe(words.map((w) => w.segs.map((s) => s.utf8).join('')).join(''))
  })
  it('leaves uploaded subtitles as they were written', () => {
    const manual = JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'こんにちは、\n世界' }] }, { tStartMs: 3500, dDurationMs: 9000, segs: [{ utf8: '長い字幕' }] }] })
    expect(read(manual, 'v.json3')).toEqual([{ id: 'c1000', start: 1, end: 3, text: 'こんにちは、\n世界' }, { id: 'c3500', start: 3.5, end: 12.5, text: '長い字幕' }])
  })
})

describe('text helpers', () => {
  it('cleans lines', () => {
    const cases: [string, string][] = [
      ['(先生)：始めます', '始めます'],
      ['太郎：待って', '待って'],
      ['[音楽]', ''],
      ['［拍手］ありがとう', 'ありがとう'],
      ['♪ 君が好き ♪', '君が好き'],
      ['（何だ？ あれは）', '何だ? あれは'.replace('?', '？')],
      ['- 行くよ', '行くよ'],
      ['>> そうですね', 'そうですね'],
      ['10:30に来て', '10:30に来て'],
      ['ええ（笑い声）', 'ええ'],
      ['…', ''],
      ['HARRY: Wait!', 'Wait!'],
      ['(door slams) Hello', 'Hello'],
      ['《聞こえるか》', '聞こえるか'],
    ]
    for (const [raw, clean] of cases) expect(cleanCueText(raw), raw).toBe(clean)
  })
  it('guesses languages', () => {
    expect(guessLang(['今日はいい天気'])).toBe('ja')
    expect(guessLang(['What is that? It is the end of you and me.'])).toBe('en')
    expect(guessLang(['今天天气很好'])).toBe('zh')
    expect(guessLang([])).toBe('und')
    expect(langFromFilename('Show 01.ja-JP', 'Show 01')).toBe('ja-JP')
    expect(langFromFilename('Show 01.en.forced', 'Show 01')).toBe('en')
    expect(langFromFilename('Show 01', 'Show 01')).toBeUndefined()
    expect(normaliseLang('jpn')).toBe('ja')
    expect(normaliseLang('zh-hans')).toBe('zh-Hans')
    expect(normaliseLang('1080p')).toBeUndefined()
  })
  it('recognizes formats without a file extension', () => {
    expect(parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000\nhi').format).toBe('vtt')
    expect(parseSubtitles('[Script Info]\n').format).toBe('ass')
    expect(parseSubtitles(SRT).format).toBe('srt')
  })
})

describe('saving as .srt', () => {
  const cue = (start: number, end: number, text: string) => ({ id: `c${start}`, start, end, text })
  it('writes lines that read back the same', () => {
    const cues = [cue(0, 1.954, 'おはようございます。'), cue(3599.9996, 3601.5, '今日は\nいい天気ですね。'), cue(3700.05, 3702, '3')]
    const text = toSrt(cues)
    expect(text).toContain('2\n01:00:00,000 --> 01:00:01,500\n今日は\nいい天気ですね。\n')
    expect(readSubtitles(new TextEncoder().encode(text), 'a.srt').map((c) => [c.start, c.end, c.text])).toEqual([[0, 1.954, 'おはようございます。'], [3600, 3601.5, '今日は\nいい天気ですね。'], [3700.05, 3702, '3']])
  })
  it('leaves out lines without text, and empty lines inside one', () => {
    expect(toSrt([cue(0, 1, ' '), cue(1, 2, 'はい\n\nいいえ')])).toBe('1\n00:00:01,000 --> 00:00:02,000\nはい\nいいえ\n')
    expect(toSrt([cue(0, 1, '')])).toBe('')
  })
  it('suggests a name that is free and safe', () => {
    expect(srtName('第1話', 'ja', () => false)).toBe('第1話.ja.srt')
    expect(srtName('a', 'ja', (n) => n === 'a.ja.srt' || n === 'a.edited.ja.srt')).toBe('a.edited2.ja.srt')
    expect(srtName('../what: "this"?', 'und', () => false)).toBe('what this.srt')
    expect(Buffer.byteLength(srtName('あ'.repeat(200), 'ja', () => false))).toBeLessThan(255)
  })
})
