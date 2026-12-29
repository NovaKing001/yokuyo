import { describe, expect, it } from 'vitest'
import type { BookBlock, BookChapter, BookRun } from '@shared/books'
import { runText } from '@shared/books'
import type { LineText } from '@shared/types'
import type { KnownMark } from '@/lib/known'
import { beginFor, fill, firstSentence, headingAt, layOut, MOST, pageBreaks, printed, progressAt, sentenceOf, shapeOf, textsBetween, weight, type Stretch } from '@/reader/text'

/** '食べ:た/べ' is a word with た above 食; words are divided by spaces */
const line = (spec: string): LineText => {
  const tokens = spec.split(' ').map((w) => {
    const furigana = w.split('|').map((x) => { const [text, ruby] = x.split(':'); return ruby ? { text, ruby } : { text } })
    return { surface: furigana.map((f) => f.text).join(''), reading: '', furigana, pos: '名詞', moraStart: 0, moraCount: 1 }
  })
  return { text: tokens.map((t) => t.surface).join(''), tokens, morae: [] }
}
const all = (n: number, v: boolean) => Array.from({ length: n }, () => v)
/** [word mark|text(reading){mark of a part}] */
const show = (s: Stretch[]) => s.map((x) => (x.to === undefined ? '' : '→') + x.pieces.map((p) => `${p.mark ?? ''}[${p.units.map((u) => { const t = u.bits.map((b) => b.text + (b.mark ? `{${b.mark}}` : '')).join('+'); return u.ruby === undefined ? t : `<${t}>${u.ruby}` }).join(' ')}]`).join('')).join(' ')
const text = (s: Stretch[]) => s.flatMap((x) => x.pieces.flatMap((p) => p.units.flatMap((u) => u.bits.map((b) => b.text)))).join('')

describe('the text of the reader', () => {
  const runs: BookRun[] = ['私は', { text: '憚', ruby: 'はば' }, 'かる遠慮と']
  const l = line('私:わたし は 憚:はばか|る'.replace('憚:はばか|る', '憚:はば|かる') + ' 遠慮:えんりょ と')
  const marks: (KnownMark | undefined)[] = [undefined, undefined, 'l4', 'l1', undefined]
  const hard = [false, false, false, true, false]

  it('keeps plain text in one piece', () => {
    expect(show(layOut(['私は遠慮と'], 'printed'))).toBe('[私は遠慮と]')
    expect(show(layOut(['私は遠慮と'], 'printed', { line: line('私 は 遠慮 と'), marks: [], hard: [] }))).toBe('[私は遠慮と]')
    expect(layOut([], 'all')).toEqual([])
  })
  it('puts a printed reading into its word', () => {
    expect(show(layOut(runs, 'printed', { line: l, marks, hard }))).toBe('[私は]l4[<憚>はば かる]l1[遠慮][と]')
  })
  it('adds the other readings, and lets the printed one win', () => {
    const own = line('私:わたし は 憚:ダメ|かる 遠慮:えんりょ と')
    expect(show(layOut(runs, 'all', { line: own, marks, hard }))).toBe('[<私>わたし][は]l4[<憚>はば かる]l1[<遠慮>えんりょ][と]')
  })
  it('shows only readings of hard words', () => {
    expect(show(layOut(runs, 'unknown', { line: l, marks, hard }))).toBe('[私は]l4[憚 かる]l1[<遠慮>えんりょ][と]'.replace('憚 かる', '憚 かる'))
    expect(show(layOut(runs, 'none', { line: l, marks, hard }))).not.toContain('<')
  })
  it('never tears a base from its reading when words end inside of it', () => {
    const r: BookRun[] = ['あ', { text: '二三日', ruby: 'にさんち' }, 'い']
    const out = layOut(r, 'printed', { line: line('あ二 三 日い'), marks: ['l1', undefined, 'l3'], hard: all(3, true) })
    expect(show(out)).toBe('l1[あ][<二{l1}+三+日{l3}>にさんち]l3[い]')
  })
  it('ignores an analysis of another text', () => {
    expect(show(layOut(['abc'], 'all', { line: line('x:y'), marks: ['l1'], hard: [true] }))).toBe('[abc]')
  })
  it('keeps characters that stand side by side together, and signs and links apart', () => {
    const r: BookRun[] = [{ text: '12', tcy: true }, '月', { sign: 's.png', alt: '' }, { text: '先へ', to: { chapter: 1, block: 0, at: 0 } }]
    const out = layOut(r, 'all', { line: line('1 2 月 〓 先:さき へ'), marks: ['l1', 'l2', undefined, undefined, 'l3', undefined], hard: all(6, true) })
    expect(show(out)).toBe('l1[12][月][〓] →l3[<先>さき][へ]')
    expect(out[0].pieces[2].units[0].bits[0].sign).toBe('s.png')
  })
  it('never loses or doubles a character, wherever words, readings and runs end', () => {
    let seed = 5
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const cut = (t: string) => { const o: string[] = []; for (let i = 0; i < t.length;) { const n = 1 + rnd(4); o.push(t.slice(i, i + n)); i += n } return o }
    for (let k = 0; k < 400; k++) {
      const t = '一二三四五六七八九十百千'
      const r: BookRun[] = cut(t).map((x) => [x, { text: x, ruby: 'る' }, { text: x, tcy: true as const }, { text: x, to: 'https://a.b' }, { text: x, bold: true as const, dots: true as const }][rnd(5)])
      const words = cut(t)
      const own = line(words.map((x) => (rnd(2) ? `${x}:よ` : x)).join(' '))
      for (const f of ['printed', 'all', 'unknown', 'point', 'none'] as const) {
        const out = layOut(r, f, { line: own, marks: words.map(() => (['l1', 'l2', undefined] as const)[rnd(3)]), hard: words.map(() => !!rnd(2)) })
        expect(text(out)).toBe(r.map(runText).join(''))
        const bases = out.flatMap((s) => s.pieces.flatMap((p) => p.units.filter((u) => u.ruby === 'る').map((u) => u.bits.map((b) => b.text).join(''))))
        if (f !== 'none' && f !== 'unknown') expect(bases).toEqual(r.flatMap((x) => (typeof x !== 'string' && 'ruby' in x && x.ruby ? [x.text] : [])))
      }
    }
  })
  it('knows where printed readings stand', () => expect(printed(runs)).toEqual([{ from: 2, to: 3, ruby: 'はば' }]))
})

describe('places in a book', () => {
  const chapter: BookChapter = { blocks: [{ type: 'h', level: 1, runs: ['題'] }, { type: 'image', image: 'x', alt: '' }, { type: 'p', runs: ['あいうえお'] }, { type: 'p', runs: ['かき'] }] }
  const book = { chars: [2, 8, 10], contents: [{ title: 'a', level: 1, place: { chapter: 0, block: 0, at: 0 } }, { title: 'b', level: 1, place: { chapter: 1, block: 2, at: 0 } }] }
  it('measures how far a place is', () => {
    expect(progressAt(book, { chapter: 1, block: 2, at: 3 }, chapter)).toBeCloseTo(6 / 20)
    expect(progressAt({ chars: [0, 0] }, { chapter: 1, block: 0, at: 0 }, undefined)).toBe(0.5)
  })
  it('finds the heading a place is under', () => {
    expect(headingAt(book, { chapter: 1, block: 1, at: 0 })).toBe(0)
    expect(headingAt(book, { chapter: 1, block: 2, at: 4 })).toBe(1)
  })
  it('finds sentences by place', () => {
    expect(sentenceOf(chapter, { chapter: 1, block: 2, at: 2 })).toMatchObject({ chapter: 1, block: 2, from: 0, text: 'あいうえお', kana: [] })
    expect(sentenceOf(chapter, { chapter: 1, block: 1, at: 0 })).toBeNull()
    expect(firstSentence(chapter, { chapter: 1, block: 1, at: 0 }, null)?.text).toBe('あいうえお')
    expect(firstSentence(chapter, { chapter: 1, block: 2, at: 2 }, null)?.text).toBe('かき')
    expect(firstSentence(chapter, { chapter: 1, block: 2, at: 2 }, { chapter: 1, block: 2, at: 4 })?.text).toBe('あいうえお')
  })
  it('takes the text of a page, with whole words at its edges', () => {
    const from = { chapter: 1, block: 2, at: 1 }
    expect(textsBetween(chapter, from, { chapter: 1, block: 3, at: 1 }, () => null)).toEqual(['いうえお', 'か'])
    expect(textsBetween(chapter, from, { chapter: 1, block: 3, at: 1 }, (b) => (b === 2 ? line('あい うえお') : line('かき')))).toEqual(['あいうえお', 'かき'])
    expect(textsBetween(chapter, from, null, () => null)).toEqual(['いうえお', 'かき'])
  })
})

describe('the part of a chapter that is in the page', () => {
  const p = (n: number): BookBlock => ({ type: 'p', runs: ['あ'.repeat(n)] })
  it('stays small, and always goes on', () => {
    const blocks = Array.from({ length: 100 }, () => p(500))
    const to = fill(blocks, 0, 100, MOST)
    expect(blocks.slice(0, to).reduce((n, b) => n + weight(b), 0)).toBeLessThan(MOST + 600)
    expect(fill([p(90000), p(1)], 0, 2, MOST)).toBe(1)
    expect(fill([p(90000), p(1)], 0, 2, MOST, 90000)).toBe(2)
  })
  it('begins a chapter at its start, and a very long one at a block that is always the same', () => {
    const blocks = Array.from({ length: 400 }, () => p(500))
    expect(beginFor(blocks, 10)).toBe(0)
    const far = beginFor(blocks, 300)
    expect(far).toBeGreaterThan(270)
    expect(beginFor(blocks, far)).toBe(far)
    expect(beginFor(blocks, 299)).toBeLessThanOrEqual(299)
  })
  it('leaves out page breaks at both ends', () => {
    const b: BookBlock = { type: 'break' }
    expect(pageBreaks([b, p(1), b, p(1), b])).toEqual([false, false, true, false, false])
  })
  it('is as large as whole lines and characters', () => {
    for (const bookDirection of ['vertical', 'horizontal'] as const) for (const [w, h] of [[1024, 680], [1280, 800], [3840, 2160]]) for (const bookSize of [14, 23, 48]) for (const bookMargin of [0, 0.5, 1]) {
      const s = shapeOf(w, h, { bookDirection, bookSize, bookSpacing: 2.1, bookMargin })
      expect((s.vertical ? s.width : s.height) % s.line).toBe(0)
      expect((s.vertical ? s.height : s.width) % s.size).toBe(0)
      expect(s.left).toBeGreaterThan(40)
      expect(s.top + s.height).toBeLessThan(h - 30)
    }
  })
})
