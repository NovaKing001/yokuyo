import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { blockText, type BookBlock } from '@shared/books'
import { mergeSettings } from '../../src/main/settings'
import { analyzeLine } from '@engine/text/analyze'
import { loadTextTools, type TextTools } from '@engine/text/dict'
import { familyOf, scopedCss } from '@/reader/dress'
import { layOut, pageStarts, pageWith, piecesOf, shapeOf, type Count } from '@/reader/text'

let tools: TextTools
beforeAll(async () => { tools = await loadTextTools(async (n) => { const b = readFileSync(join('public/dict', n)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }) })
const p = (...runs: Extract<BookBlock, { type: 'p' }>['runs']): BookBlock => ({ type: 'p', runs })
const pages = (blocks: BookBlock[], unit: Count['unit'], count: number, whole = true) => {
  const starts = pageStarts(blocks, { unit, count, whole }, (i) => analyzeLine(blockText(blocks[i]), tools))
  return starts.map((s, i) => { const e = starts[i + 1] ?? { block: blocks.length, at: 0 }; return blocks.map((b, k) => blockText(b).slice(k < s.block ? Infinity : k === s.block ? s.at : 0, k > e.block ? 0 : k === e.block ? e.at : undefined)).filter(Boolean).join('/') })
}

describe('pages that are counted', () => {
  const text = [p('朝起きて、顔を洗った。「はい。そうです。」と言った。'), p('　外は、雨だった。')]
  it('hold paragraphs, sentences or phrases', () => {
    expect(pages(text, 'paragraphs', 1)).toEqual(['朝起きて、顔を洗った。「はい。そうです。」と言った。', '　外は、雨だった。'])
    expect(pages(text, 'sentences', 1)).toEqual(['朝起きて、顔を洗った。', '「はい。そうです。」と言った。', '　外は、雨だった。'])
    expect(pages(text, 'sentences', 2)).toEqual(['朝起きて、顔を洗った。「はい。そうです。」と言った。', '　外は、雨だった。'])
    expect(pages(text, 'phrases', 1)).toEqual(['朝起きて、', '顔を洗った。', '「はい。そうです。」と言った。', '　外は、', '雨だった。'])
  })
  it('hold words, exactly or up to the end of a sentence', () => {
    const s = [p('私は「本」を読む。猫と犬が走る。')]
    expect(pages(s, 'words', 2, false)).toEqual(['私は「本」を', '読む。猫と', '犬が走る。'])
    expect(pages(s, 'words', 2)).toEqual(['私は「本」を読む。', '猫と犬が走る。'])
    expect(pages(s, 'words', 6)).toEqual(['私は「本」を読む。猫と犬が走る。'])
  })
  it('keep headings with their text, pictures alone, and the breaks of the book', () => {
    const image: BookBlock = { type: 'image', image: 'a.png', alt: '' }
    const b: BookBlock[] = [{ type: 'h', level: 1, runs: ['題'] }, p('一。'), p(), p('二。'), { type: 'h', level: 2, runs: ['次'] }, p('三。'), image, p('四。'), { type: 'break' }, p('五。')]
    const starts = pageStarts(b, { unit: 'paragraphs', count: 2, whole: true }, () => null)
    expect(starts).toEqual([{ block: 0, at: 0 }, { block: 4, at: 0 }, { block: 6, at: 0 }, { block: 7, at: 0 }, { block: 9, at: 0 }])
    expect(pageStarts([{ type: 'break' }], { unit: 'words', count: 1, whole: true }, () => null)).toEqual([])
    expect(pageStarts([image], { unit: 'words', count: 1, whole: true }, () => null)).toEqual([{ block: 0, at: 0 }])
  })
  it('never lose or repeat a character, and find the page of a place', () => {
    const book = JSON.parse(readFileSync('src/renderer/src/dev/book.json', 'utf8')) as { blocks: BookBlock[] }[]
    const { blocks } = book[1]
    const all = blocks.map(blockText).join('')
    for (const [unit, count, whole] of [['words', 1, false], ['words', 37, false], ['words', 60, true], ['phrases', 3, true], ['sentences', 2, true], ['paragraphs', 3, true]] as const) {
      const list = pages(blocks, unit, count, whole)
      expect(list.join('').replaceAll('/', ''), unit).toBe(all)
      expect(list.every((t) => /[\p{L}\p{N}…―─]/u.test(t)), unit).toBe(true)
    }
    const starts = pageStarts(blocks, { unit: 'sentences', count: 2, whole: true }, () => null)
    starts.forEach((s, i) => { expect(pageWith(starts, s)).toBe(i); if (s.at) expect(pageWith(starts, { ...s, at: s.at - 1 })).toBe(i - 1) })
  })
  it('do not tear kanji from their reading', () => {
    expect(pages([p('私は', { text: '海水浴場', ruby: 'うみ' }, 'に行く。')], 'words', 1, false).every((t) => !/^[水浴場]/.test(t))).toBe(true)
  })
  it('need words only when words are counted', () => expect(piecesOf('ああ。いい。', { unit: 'sentences', count: 1, whole: true })).toEqual([{ from: 0, weight: 1 }, { from: 3, weight: 1 }]))
})

describe('a page that shows a part of a text', () => {
  it('keeps the rest of it, hidden', () => {
    const out = layOut(['雨が', { text: '降', ruby: 'ふ' }, 'る。風も吹く。'], 'printed', undefined, { from: 5, to: 8 })
    const bits = out.flatMap((s) => s.pieces.flatMap((x) => x.units.flatMap((u) => u.bits.map((b) => [b.text, !!u.hide] as const))))
    expect(bits.map(([t]) => t).join('')).toBe('雨が降る。風も吹く。')
    expect(bits.filter(([, h]) => !h).map(([t]) => t).join('')).toBe('風も吹')
  })
})

describe('the look of books', () => {
  it('takes any font name without letting it out of its quotes', () => {
    expect(familyOf({ bookFont: 'own', bookFontName: 'A"; } body { x' })).toMatch(/^"A  body  x", /)
    expect(familyOf({ bookFont: 'own', bookFontName: ' ' })).toBe('var(--font)')
  })
  it('keeps own CSS inside the text', () => {
    expect(scopedCss('  ')).toBe('')
    expect(scopedCss('body { color: red } p { margin: 0 } /* } */')).toBe(':is(#rd-own-css, .rd .rd-flow) {\n& { color: red } p { margin: 0 }  \n}')
    expect(scopedCss('} .rd-bar { x: y } } p::before { content: "}" }')).toBe(':is(#rd-own-css, .rd .rd-flow) {\n .rd-bar { x: y }  p::before { content: "}" }\n}')
    expect(scopedCss('.body, p.html { x: y }')).toContain('.body, p.html {')
  })
  it('follows the space between letters and the longest line', () => {
    const s = { bookDirection: 'horizontal' as const, bookSize: 20, bookSpacing: 2, bookMargin: 0 }
    expect(shapeOf(2000, 800, s).width).toBe(920)
    expect(shapeOf(2000, 800, { ...s, bookLine: 20, bookLetters: 0.1 }).width).toBeCloseTo(440)
  })
  it('is checked before it is saved', () => {
    const s = mergeSettings({ bookWords: 5.4, bookSentences: 0, bookPage: 'pages', bookTheme: 'nothing', bookFontName: 'x'.repeat(200), bookLetters: 9 })
    expect([s.bookWords, s.bookSentences, s.bookPage, s.bookTheme, s.bookFontName.length, s.bookLetters]).toEqual([5, 1, 'full', '', 100, 0.3])
    expect(mergeSettings({ bookCss: 'p { }' }, { bookCss: '' }).bookCss).toBe('')
  })
})
