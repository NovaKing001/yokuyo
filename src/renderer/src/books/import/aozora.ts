import type { BookRun } from '@shared/books'
import { SIGN } from '@shared/books'
import { fromJis } from './jis0213'
import { Writer, plainText, type Box, type Part } from './writer'

/** The notation of Aozora Bunko, https://www.aozora.gr.jp/annotation/, as far as a reader can show it. What it doesn't know is left out. */

const digits = (s: string): string => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

/** The character that a note such as ［＃「てへん＋劣」、第3水準1-84-77］ describes; null when it gives neither its number nor its code. */
export function noted(note: string): string | null {
  const n = digits(note)
  const code = /U\+([0-9A-F]{4,6})/i.exec(n)
  if (code) {
    const c = parseInt(code[1], 16)
    if (c >= 0x20 && c <= 0x10ffff && !(c >= 0xd800 && c < 0xe000)) return String.fromCodePoint(c)
  }
  const jis = /(?:^|[^\d-])([12])-(\d{1,2})-(\d{1,2})(?![\d-])/.exec(n)
  return (jis && fromJis(+jis[1], +jis[2], +jis[3])) ?? null
}

interface Cell { c: string; ruby?: number; dots?: true; bold?: true; tcy?: number }
const kindOf = (c: string): string =>
  /[\p{Script=Han}々〆ヶ〇〓]/u.test(c) ? 'kanji' : /[ぁ-ゖゝゞ]/.test(c) ? 'hira' : /[ァ-ヺー・ヽヾ]/.test(c) ? 'kata' : /[\p{L}\p{N}'’&.,-]/u.test(c) ? 'latin' : ''

const DOTS = /傍点/
const HEAD: [RegExp, 1 | 2 | 3][] = [[/大見出し/, 1], [/中見出し/, 2], [/小見出し/, 3]]
const heading = (s: string): 1 | 2 | 3 | null => HEAD.find(([re]) => re.test(s))?.[1] ?? null

/** True for a text that uses the notes, or says where it comes from. */
export const isAozora = (text: string): boolean => /［＃[^］\n]+］/.test(text) || /【テキスト中に現れる記号について】/.test(text) || /\n底本：/.test(text)

/** `strict`: no notes in this text, so 《》 is only furigana when it can't be a quote. */
export class AozoraReader {
  readonly parts: Part[] = []
  private w = new Writer()
  private block = { indent: 0, align: undefined as 'center' | 'end' | undefined, level: null as 1 | 2 | 3 | null, bold: false, dots: false }
  private groups: string[] = []
  private sides = 0
  private hasText = false
  constructor(private readonly strict = false, /** a new chapter at each of these headings */ private readonly divide = 2) {}

  /** begins a new chapter, so that it also begins a new page */
  private turn(): void {
    if (!this.w.blocks.length) return
    this.parts.push(this.w.finish())
    this.w = new Writer()
    this.hasText = false
  }
  finish(): Part[] {
    this.parts.push(this.w.finish())
    return this.parts.filter((p) => p.blocks.length)
  }

  line(raw: string, level: 1 | 2 | 3 | null = null): void {
    const text = raw.replace(/／[″゛]＼/g, '〴〵').replace(/／＼/g, '〳〵')
    let cells: Cell[] = []
    /** where a ｜ was */
    let mark = -1
    let own = { indent: this.block.indent, align: this.block.align }
    let head = level ?? this.block.level
    const { bold, dots } = this.block
    const on: { bold: boolean; dots: boolean; tcy: number } = { bold, dots, tcy: 0 }
    let notes = false
    const put = (s: string): void => { for (const c of s) cells.push({ c, ...(on.bold ? { bold: true } : {}), ...(on.dots ? { dots: true } : {}), ...(on.tcy ? { tcy: on.tcy } : {}) }) }
    const flush = (): void => {
      if (cells.length || !notes) this.paragraph(cells, head, own)
      cells = []
      mark = -1
    }

    const RE = /※?［[＃#]((?:[^［］]|［[^［］]*］)*)］|《《([^《》\n]+)》》|《([^《》\n]*)》|(｜)(?=[^｜《\n]+《)|[^※［《｜]+|[\s\S]/g
    for (const m of text.matchAll(RE)) {
      const [all, note, dotted, ruby, bar] = m
      if (note !== undefined) {
        if (all.startsWith('※')) { put(noted(note) ?? SIGN); continue }
        notes = true
        const n = digits(note)
        if (/^改(ページ|丁|段|見開き)/.test(n)) { flush(); this.turn(); own = { indent: this.block.indent, align: this.block.align }; continue }
        const about = /^「(.*)」(?:に|は|の左に)([^「」]*|「[^」]*」の(?:ルビ|注記))$/.exec(n)
        if (about) {
          const what = about[2]
          const lv = heading(what)
          if (lv) { head = lv; continue }
          if (!DOTS.test(what) && !/太字|縦中横/.test(what)) continue
          this.style(cells, digits(about[1]), (c, group) => { if (DOTS.test(what)) c.dots = true; else if (/太字/.test(what)) c.bold = true; else c.tcy = group })
          continue
        }
        if (/^ここから/.test(n)) {
          const lv = heading(n)
          const b = this.block
          if (lv) head = b.level = lv
          else if (/地付き|地から/.test(n)) own.align = b.align = 'end'
          else if (/中央揃え/.test(n)) own.align = b.align = 'center'
          else if (/字下げ/.test(n)) own.indent = b.indent = Math.min(20, Number(/(\d+)字下げ/.exec(n)?.[1] ?? 0))
          else if (/太字/.test(n)) on.bold = b.bold = true
          else if (DOTS.test(n)) on.dots = b.dots = true
          continue
        }
        if (/終わり$/.test(n)) {
          const b = this.block
          if (/^ここで/.test(n)) {
            flush()
            if (heading(n)) head = b.level = null
            else if (/地付き|字上げ/.test(n)) own.align = b.align = undefined
            else if (/中央揃え/.test(n)) own.align = b.align = undefined
            else if (/字下げ/.test(n)) own.indent = b.indent = 0
            else if (/太字/.test(n)) on.bold = b.bold = false
            else if (DOTS.test(n)) on.dots = b.dots = false
          } else if (/太字/.test(n)) on.bold = false
          else if (DOTS.test(n)) on.dots = false
          else if (/縦中横/.test(n)) on.tcy = 0
          continue
        }
        const lv = /^(?:同行|窓)?[大中小]見出し$/.test(n) ? heading(n) : null
        if (lv) head = lv
        else if (/^(?:地付き|地から\d+字上げ)$/.test(n)) { if (cells.length) flush(); own = { indent: 0, align: 'end' } }
        else if (/^\d+字下げ$/.test(n)) own.indent = Math.min(20, parseInt(n))
        else if (/^天付き/.test(n)) own.indent = 0
        else if (/^太字$/.test(n)) on.bold = true
        else if (/^[^「」]*傍点$/.test(n)) on.dots = true
        else if (/^縦中横$/.test(n)) on.tcy = ++this.sides
        continue
      }
      if (dotted !== undefined) {
        const from = cells.length
        put(dotted)
        for (const c of cells.slice(from)) c.dots = true
        continue
      }
      if (ruby !== undefined) {
        const marked = mark >= 0
        let from = marked ? mark : cells.length
        mark = -1
        if (!marked && cells.length) {
          const kind = kindOf(cells[cells.length - 1].c)
          while (kind && from > 0 && cells[from - 1].ruby === undefined && kindOf(cells[from - 1].c) === kind) from--
          if (this.strict && kind !== 'kanji') from = cells.length
        }
        if (from >= cells.length || !ruby || (this.strict && !/^[ぁ-ゖァ-ヺー・\s　]+$/.test(ruby) && !marked)) { put(all); continue }
        const group = this.groups.push(ruby) - 1
        for (const c of cells.slice(from)) c.ruby = group
        continue
      }
      if (bar) mark = cells.length
      else put(all)
    }
    flush()
  }

  /** Finds the words that a note is about, the last ones before it. */
  private style(cells: Cell[], wanted: string, set: (c: Cell, group: number) => void): void {
    const want = [...wanted.replace(/※?［＃([^］]*)］/g, (_, n: string) => noted(n) ?? SIGN).replace(/｜|《[^》]*》/g, '')]
    const group = ++this.sides
    for (let from = cells.length - want.length; want.length && from >= 0; from--) {
      if (!want.every((c, i) => digits(cells[from + i].c) === c)) continue
      for (const c of cells.slice(from, from + want.length)) set(c, group)
      return
    }
  }

  private paragraph(cells: Cell[], level: 1 | 2 | 3 | null, own: { indent: number; align?: 'center' | 'end' }): void {
    const blank = !cells.some(({ c }) => c.trim())
    if (level && level <= this.divide && !blank && this.hasText) this.turn()
    if (!level && !blank) this.hasText = true
    for (let i = 0; i < cells.length;) {
      const a = cells[i]
      let to = i + 1
      const same = (b: Cell): boolean => b.ruby === a.ruby && b.dots === a.dots && b.bold === a.bold && b.tcy === a.tcy
      while (to < cells.length && same(cells[to])) to++
      const ruby = a.ruby === undefined ? undefined : this.groups[a.ruby]
      this.w.text(cells.slice(i, to).map((x) => x.c).join(''), { tcy: a.tcy ? true : undefined, dots: a.dots, bold: a.bold }, ruby, true)
      i = to
    }
    const box: Box = level ? { type: 'h', level, indent: 0 } : { type: 'p', level: 3, ...own }
    this.w.end(box, true)
  }
}

/** Title and author stand at the top, a note about the signs follows, and the source is at the end. */
export function readAozora(text: string): { title: string; author: string; parts: Part[] } {
  const lines = text.split('\n')
  const first = lines.findIndex((l) => l.trim())
  let at = Math.max(0, first)
  const top: string[] = []
  while (at < lines.length && lines[at].trim() && !/^-{10,}/.test(lines[at]) && top.length < 8) top.push(lines[at++].trim())
  // Without these lines the file is no whole book, only a text with the same notes.
  const named = top.length > 0 && top.length < 8 && top.every((l) => l.length < 60 && !/^［＃|。$/.test(l))
  const clean = (l: string): string => {
    const r = new AozoraReader()
    r.line(l)
    return r.finish().map((p) => p.blocks.map((b) => ('runs' in b ? plainText(b.runs) : '')).join('')).join('')
  }
  if (!named) at = Math.max(0, first)
  const people = top.slice(1)
  const author = people.filter((l) => !/(訳|編|校訂|著者名)$/.test(l)).at(-1) ?? people.at(-1) ?? ''
  const rule = lines.findIndex((l, i) => i >= at && i < at + 6 && /^-{10,}\s*$/.test(l))
  if (rule >= 0) {
    const end = lines.findIndex((l, i) => i > rule && i < rule + 80 && /^-{10,}\s*$/.test(l))
    if (end > 0) at = end + 1
  }
  let stop = lines.findLastIndex((l) => /^底本：/.test(l))
  if (stop < at) stop = lines.length
  const reader = new AozoraReader()
  for (const l of lines.slice(at, stop)) if (!/^［＃本文終わり］/.test(l)) reader.line(l)
  return { title: named ? clean(top[0]) : '', author: named ? clean(author) : '', parts: reader.finish() }
}

/** For tests and the preview. */
export const runsOf = (line: string): BookRun[] => {
  const r = new AozoraReader()
  r.line(line)
  const [b] = r.finish()[0]?.blocks ?? []
  return b && 'runs' in b ? b.runs : []
}
