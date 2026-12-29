import { describe, expect, it } from 'vitest'
import { blockText, type BookBlock } from '@shared/books'
import { isAozora, noted, readAozora, runsOf } from '@/books/import/aozora'
import { readCss, readLook } from '@/books/import/css'
import { garbled } from '@/books/import'
import { textToBook } from '@/books/import/text'
import { Writer, assemble, type Part } from '@/books/import/writer'

const AOZORA = `題の話
A long subtitle
山田太郎
佐藤花子訳

-------------------------------------------------------
【テキスト中に現れる記号について】

《》：ルビ
（例）私《わたくし》は
-------------------------------------------------------

［＃２字下げ］上　先生と私［＃「上　先生と私」は大見出し］


［＃５字下げ］一［＃「一」は中見出し］

　私《わたくし》は一番｜獰悪《どうあく》な※［＃「てへん＋劣」、第3水準1-84-77］を見た。
　猫はいるいる［＃「いる」に傍点］と12［＃「12」は縦中横］匹。
［＃ここから３字下げ］
手紙
［＃ここで字下げ終わり］
［＃地から３字上げ］大正五年
［＃５字下げ］二［＃「二」は中見出し］
つづく
［＃改ページ］
おわり



底本：「本」出版社
入力：だれか
`
const texts = (blocks: BookBlock[]) => blocks.map(blockText)

describe('Aozora Bunko texts', () => {
  const { title, author, parts } = readAozora(AOZORA)
  it('gives title and author, and leaves out the notes at both ends', () => {
    expect([title, author]).toEqual(['題の話', '山田太郎'])
    const all = parts.flatMap((p) => texts(p.blocks)).join('')
    expect(all).not.toMatch(/記号|底本|入力|［＃|《/)
  })
  it('begins a chapter at headings and page breaks', () => {
    expect(parts.map((p) => texts(p.blocks)[0])).toEqual(['上　先生と私', '二', 'おわり'])
    expect(parts[0].blocks.slice(0, 3)).toEqual([{ type: 'h', level: 1, runs: ['上　先生と私'] }, { type: 'h', level: 2, runs: ['一'] }, expect.objectContaining({ type: 'p' })])
  })
  it('reads furigana, characters by number, dots, 縦中横 and indents', () => {
    const [, , a, b, letter, date] = parts[0].blocks
    expect(a).toEqual({ type: 'p', runs: [{ text: '私', ruby: 'わたくし' }, 'は一番', { text: '獰悪', ruby: 'どうあく' }, 'な挘を見た。'] })
    expect(b).toEqual({ type: 'p', runs: ['猫はいる', { text: 'いる', dots: true }, 'と', { text: '12', tcy: true }, '匹。'] })
    expect(letter).toEqual({ type: 'p', runs: ['手紙'], indent: 3 })
    expect(date).toEqual({ type: 'p', runs: ['大正五年'], align: 'end' })
  })
  it('knows how far furigana reaches back', () => {
    expect(runsOf('この東京都《とうきょうと》へ')).toEqual(['この', { text: '東京都', ruby: 'とうきょうと' }, 'へ'])
    expect(runsOf('一ヶ月《いっかげつ》')).toEqual([{ text: '一ヶ月', ruby: 'いっかげつ' }])
    expect(runsOf('ただのABC《エービーシー》')).toEqual(['ただの', { text: 'ABC', ruby: 'エービーシー' }])
    expect(runsOf('｜縦線だけ')).toEqual(['｜縦線だけ'])
  })
  it('keeps a character it can not name as a sign, and unfolds ／＼', () => {
    expect(runsOf('※［＃「何かの字」、ページ数-行数］だ')).toEqual(['〓だ'])
    expect(runsOf('いろ／＼と')).toEqual(['いろ〳〵と'])
    expect(noted('「あ」、U+20B9F、1-2')).toBe('𠮟')
    expect(noted('ローマ数字1、1-13-21')).toBe('Ⅰ')
    expect(noted('「あ」、U+D800')).toBeNull()
  })
  it('reads notes with a beginning and an end', () => {
    expect(runsOf('あ［＃傍点］い［＃傍点終わり］う［＃太字］え［＃太字終わり］［＃「う」はママ］')).toEqual(['あ', { text: 'い', dots: true }, 'う', { text: 'え', bold: true }])
  })
})

describe('plain texts', () => {
  it('leaves 《》 alone where it is a quote', () => {
    const b = textToBook('彼は《魔王》と《kiss》を見た。漢字《かんじ》と《《強調》》。', 'x')
    expect(isAozora('彼は《魔王》')).toBe(false)
    expect(b.chapters[0].blocks[0]).toEqual({ type: 'p', runs: ['彼は《魔王》と《kiss》を見た。', { text: '漢字', ruby: 'かんじ' }, 'と', { text: '強調', dots: true }, '。'] })
  })
  it('finds chapters, and takes the name of the file', () => {
    const b = textToBook('\ufeffはじめの文。\r\n\r\n第一章　旅立ち\r\n　行く。\r\n第二章\r\n　帰る。第三章という。', '旅.txt'.replace('.txt', ''))
    expect(b.title).toBe('旅')
    expect(b.contents.map((c) => [c.title, c.level, c.place.chapter])).toEqual([['第一章　旅立ち', 1, 1], ['第二章', 1, 2]])
    expect(b.chapters).toHaveLength(3)
  })
  it('does not stumble over odd ones', () => {
    for (const t of ['', '\n\n', '［＃', '《》', '｜《》', '［＃「」に傍点］', '※［＃］', '［＃改ページ］［＃改ページ］', '-'.repeat(5000), '《'.repeat(3000), '｜'.repeat(3000), '［＃「'.repeat(3000)]) {
      const from = Date.now()
      expect(() => textToBook(t, 'x'), t.slice(0, 10)).not.toThrow()
      expect(Date.now() - from).toBeLessThan(1500)
    }
  })
  it('knows a wrong encoding when it sees one', () => {
    const jp = '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。'
    expect(garbled(jp, 'shift_jis')).toBe(false)
    expect(garbled('ﾌ矣ｬｮｳ ﾏ﨑ﾘ ､ﾇ､｢､・ ﾌｾﾁｰ､ﾏ､ﾞ､ﾀﾌｵ､､｡', 'shift_jis')).toBe(true)
    expect(garbled('a\ufffd\ufffd\ufffd', 'utf-8')).toBe(true)
    expect(garbled('Plain English', 'utf-8')).toBe(false)
  })
})

describe('chapters', () => {
  const p = (n: number): BookBlock => ({ type: 'p', runs: ['あ'.repeat(n)] })
  it('cuts long ones between paragraphs, rather before a heading, and finds every place again', () => {
    const long: Part = { blocks: [p(40), p(30), { type: 'h', level: 2, runs: ['見出し'] }, p(30), p(30), p(300)], ids: new Map([['head', { block: 2, at: 0 }], ['last', { block: 5, at: 9 }]]) }
    const { chapters, find } = assemble([{ blocks: [], ids: new Map() }, long, { blocks: [p(1)], ids: new Map() }], 100)
    expect(chapters.map((c) => c.blocks.length)).toEqual([2, 3, 1, 1])
    expect(find(0)).toEqual({ chapter: 0, block: 0, at: 0 })
    expect(find(1, 'head')).toEqual({ chapter: 1, block: 0, at: 0 })
    expect(find(1, 'last')).toEqual({ chapter: 2, block: 0, at: 9 })
    expect(find(1, 'nowhere')).toEqual({ chapter: 0, block: 0, at: 0 })
    expect(find(2)).toEqual({ chapter: 3, block: 0, at: 0 })
    expect(find(3)).toBeNull()
  })
  it('joins the lines of a file, but keeps spaces between other words', () => {
    const w = new Writer()
    w.text('\n　日本\n  語の <b> two\n words　')
    w.end({ type: 'p', level: 3, indent: 0 })
    expect(w.finish().blocks).toEqual([{ type: 'p', runs: ['日本語の <b> two words'] }])
  })
})

describe('styles', () => {
  it('reads only what matters', () => {
    expect(readLook('color:red;-epub-text-combine:horizontal; -webkit-text-emphasis-style : sesame;font-weight:normal')).toEqual({ tcy: true, dots: true, bold: false })
    expect(readLook('-epub-writing-mode: vertical-rl; margin: 0')).toEqual({ flat: false })
    expect(readLook('color:blue')).toBeNull()
  })
  it('gets over at-rules, comments and broken ends', () => {
    const css = '@charset "utf-8";@import url("a.css");/* .no{display:none} */@font-face{font-family:x;src:url(y)}@media print{.p{display:none}}.a, span.b > i{text-align:right}.c{display:none'
    const asked: string[] = []
    expect(readCss(css, (h) => { asked.push(h); return [] })).toEqual([{ selector: '.a', look: { align: 'end' } }, { selector: 'span.b > i', look: { align: 'end' } }, { selector: '.c', look: { hidden: true } }])
    expect(asked).toEqual(['a.css'])
    for (const t of ['', '{', '}', '@', '/*', '@media{', '@import', ';;;', '{'.repeat(9999), '@x{'.repeat(9999)]) expect(() => readCss(t)).not.toThrow()
  })
})
