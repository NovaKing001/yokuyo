import { wordHeads } from '@/lib/known'
import { blockText, runText, type BookPage, type Book, type BookBlock, type BookChapter, type BookFurigana, type BookPlace, type BookRun, type BookSentence } from '@shared/books'
import type { FuriganaRule } from '@shared/furigana'
import { splitSentences } from '@shared/sentences'
import type { LineText } from '@shared/types'
import type { KnownMark } from '@/lib/known'

/** Text that looks the same from end to end. `mark` only where words are cut apart by a reading that belongs to both. */
export interface Bit { text: string; sign?: string; tcy?: true; dots?: true; bold?: true; mark?: KnownMark }
/** Text with one reading above it, or none. */
export interface Unit { ruby?: string; /** shows even where the others wait for the pointer */ always?: true; bits: Bit[]; /** on another page */ hide?: true }
export interface Piece { mark?: KnownMark; units: Unit[] }
/** Pieces that lead somewhere, or nowhere. */
export interface Stretch { to?: BookPlace | string; pieces: Piece[] }
interface Reading { from: number; to: number; ruby: string }
/** What is known about the words of a text, by token. */
export interface Read { line: LineText | null; marks: (KnownMark | undefined)[]; hard: boolean[]; rules?: (FuriganaRule | undefined)[]; /** with `unknown`: what the book prints shows whatever the status */ keep?: boolean }

/** The readings that a book prints, by their place in the text. */
export function printed(runs: BookRun[]): Reading[] {
  let at = 0
  return runs.flatMap((r) => { const from = at; at += runText(r).length; return typeof r !== 'string' && 'ruby' in r && r.ruby ? [{ from, to: at, ruby: r.ruby }] : [] })
}
const meets = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to && b.from < a.to

/** The part of a text that is on the page. The rest stays in it, hidden, so that every place and every sentence is still whole. */
export interface Clip { from: number; to: number }
/** What the page draws for a text. Words and printed readings may overlap in any way: a reading always keeps its whole base,
 *  and a word that only has a part of it is drawn in pieces. */
export function layOut(runs: BookRun[], furigana: BookFurigana, read?: Read, clip?: Clip): Stretch[] {
  const text = runs.map(runText).join('')
  const parts: { from: number; to: number; run: BookRun }[] = []
  for (const run of runs) { const from = parts.at(-1)?.to ?? 0; const to = from + runText(run).length; if (to > from) parts.push({ from, to, run }) }
  const link = (r: BookRun) => (typeof r !== 'string' && 'to' in r ? r.to : undefined)
  const words: { from: number; to: number }[] = []
  // An analysis of any other text would put everything in the wrong place.
  const line = read?.line && read.line.tokens.map((t) => t.surface).join('') === text ? read.line : null
  line?.tokens.forEach((t) => { const from = words.at(-1)?.to ?? 0; words.push({ from, to: from + t.surface.length }) })
  const rule = (i: number) => read?.rules?.[i]
  // What was chosen for a word goes first, then its status.
  const wants = (i: number): boolean => (rule(i) ? rule(i) === 'always' : furigana !== 'unknown' || !!read?.hard[i])
  const over = (r: { from: number; to: number }, test: (i: number) => boolean) => words.some((w, i) => meets(w, r) && test(i))

  const own = furigana === 'none' ? [] : printed(runs)
  const keep = furigana !== 'unknown' || !!read?.keep
  const readings = line ? own.filter((r) => over(r, (i) => wants(i) || (keep && rule(i) !== 'never'))) : keep ? [...own] : []
  if (line && furigana !== 'none') {
    // A reading that would cross a link or squeeze over characters set side by side is left out.
    const edges = parts.filter((p) => typeof p.run !== 'string' && (link(p.run) !== undefined || 'tcy' in p.run))
    line.tokens.forEach((t, i) => {
      let at = words[i].from
      for (const f of t.furigana) {
        const r = { from: at, to: (at += f.text.length), ruby: f.ruby ?? '' }
        if (r.ruby && (furigana === 'printed' ? rule(i) === 'always' : wants(i)) && !own.some((o) => meets(o, r)) && !edges.some((e) => meets(e, r) && !(r.from >= e.from && r.to <= e.to && link(e.run) !== undefined))) readings.push(r)
      }
    })
    readings.sort((a, b) => a.from - b.from)
  }

  // Characters set side by side stay together, whatever words they belong to.
  const tight = parts.filter((p) => typeof p.run !== 'string' && 'tcy' in p.run && p.run.tcy)
  const cuts = [...new Set([...parts.map((p) => p.from), ...readings.flatMap((r) => [r.from, r.to]), ...words.map((w) => w.from), ...(clip ? [clip.from, clip.to] : [])])]
    .filter((c) => c < text.length && !tight.some((t) => c > t.from && c < t.to)).sort((a, b) => a - b)
  const MIXED = -2
  const units: { unit: Unit; reading: number; word: number; to?: BookPlace | string }[] = []
  let p = 0
  let r = 0
  let w = 0
  cuts.forEach((from, i) => {
    while (parts[p].to <= from) p++
    while (r < readings.length && readings[r].to <= from) r++
    while (w < words.length && words[w].to <= from) w++
    const { run } = parts[p]
    const reading = r < readings.length && readings[r].from <= from ? r : -1
    const bit: Bit = { text: text.slice(from, cuts[i + 1] ?? text.length) }
    if (typeof run !== 'string') {
      if ('sign' in run) bit.sign = run.sign
      else { if (run.tcy) bit.tcy = true; if (run.dots) bit.dots = true; if (run.bold) bit.bold = true }
    }
    const mark = line ? read?.marks[w] : undefined
    if (mark) bit.mark = mark
    const before = units[units.length - 1]
    const hide = clip && (from < clip.from || from >= clip.to)
    if (before && reading >= 0 && before.reading === reading && !before.unit.hide === !hide) { before.unit.bits.push(bit); if (before.word !== w) before.word = MIXED }
    else units.push({ unit: { ...(reading >= 0 ? { ruby: readings[reading].ruby, ...(furigana === 'point' && over(readings[reading], (i) => rule(i) === 'always') ? { always: true as const } : {}) } : {}), bits: [bit], ...(hide ? { hide } : {}) }, reading, word: w, to: link(run) })
  })

  const out: Stretch[] = []
  let word = MIXED
  const plain = (x: Piece) => x.units.every((u) => !u.hide) && !x.mark && x.units.every((u) => u.ruby === undefined && u.bits.every((b) => !b.mark && !b.sign && !b.tcy && !b.dots && !b.bold))
  for (const u of units) {
    if (!out.length || out[out.length - 1].to !== u.to) { out.push({ ...(u.to === undefined ? {} : { to: u.to }), pieces: [] }); word = MIXED }
    const { pieces } = out[out.length - 1]
    const last = pieces[pieces.length - 1]
    if (u.word !== MIXED && u.word === word) { last.units.push(tidy(u.unit)); continue }
    word = u.word
    const { mark } = u.unit.bits[0]
    const piece: Piece = u.word === MIXED ? { units: [u.unit] } : { ...(mark ? { mark } : {}), units: [tidy(u.unit)] }
    // Plain text needs no element of its own, so it stays in one piece.
    if (last && plain(last) && plain(piece)) last.units.at(-1)!.bits.at(-1)!.text += piece.units[0].bits[0].text
    else pieces.push(piece)
  }
  return out
}
/** The whole word has the mark, so its parts need none. */
const tidy = (u: Unit): Unit => { for (const b of u.bits) delete b.mark; return u }

// ───────────── Places ─────────────
export const order = (a: BookPlace, b: BookPlace): number => a.chapter - b.chapter || a.block - b.block || a.at - b.at
/** How far a place is, 0..1 by characters. */
export function progressAt({ chars }: Pick<Book, 'chars'>, place: BookPlace, chapter: BookChapter | undefined): number {
  const all = chars.reduce((n, c) => n + c, 0)
  // A book of pictures only
  if (!all) return chars.length ? place.chapter / chars.length : 0
  const before = chars.slice(0, place.chapter).reduce((n, c) => n + c, 0)
  const inside = chapter?.blocks.slice(0, place.block).reduce((n, b) => n + blockText(b).length, place.at) ?? 0
  return Math.min(1, (before + inside) / all)
}
/** The same for its chapter alone. */
export const progressIn = ({ chars }: Pick<Book, 'chars'>, place: BookPlace, chapter: BookChapter | undefined): number => progressAt({ chars: [chars[place.chapter]] }, { ...place, chapter: 0 }, chapter)
/** The heading in the table of contents that a place comes under. */
export const headingAt = ({ contents }: Pick<Book, 'contents'>, place: BookPlace): number => contents.reduce((found, c, i) => (order(c.place, place) <= 0 ? i : found), -1)

/** The sentence at a place, with the readings the book prints in it, by their place in the text of the block. */
export function sentenceOf(chapter: BookChapter | undefined, place: BookPlace): (BookSentence & { kana: Reading[] }) | null {
  const block = chapter?.blocks[place.block]
  if (!block || !('runs' in block)) return null
  const text = blockText(block)
  const s = splitSentences(text).find((x) => place.at >= x.from && place.at < x.to)
  if (!s) return null
  return { chapter: place.chapter, block: place.block, from: s.from, to: s.to, text: text.slice(s.from, s.to), kana: printed(block.runs).filter((r) => r.from >= s.from && r.to <= s.to) }
}

/** The first sentence that begins on a page, or the one that goes on there when none does. */
export function firstSentence(chapter: BookChapter | undefined, from: BookPlace, to: BookPlace | null) {
  let going: ReturnType<typeof sentenceOf> = null
  for (let at = from; chapter && at.block < chapter.blocks.length && (!to || order(at, to) < 0);) {
    const s = sentenceOf(chapter, at)
    if (s && /[\p{L}\p{N}]/u.test(s.text)) {
      if (s.from >= at.at) return s
      going ??= s
    }
    at = s ? { ...at, at: s.to } : { ...at, block: at.block + 1, at: 0 }
  }
  return going
}

/** The text between two places of a chapter, one string for each block. `lines`: where words begin, so that a word at the edge stays whole. */
export function textsBetween(chapter: BookChapter | undefined, from: BookPlace, to: BookPlace | null, line: (block: number) => LineText | null | undefined): string[] {
  if (!chapter) return []
  const last = !to || to.chapter !== from.chapter ? chapter.blocks.length - 1 : to.block
  return chapter.blocks.slice(from.block, last + 1).flatMap((b, i) => {
    const block = from.block + i
    const text = blockText(b)
    const edges = [0]
    line(block)?.tokens.forEach((t) => edges.push(edges[edges.length - 1] + t.surface.length))
    const word = edges[edges.length - 1] === text.length ? edges : null
    let a = block === from.block ? from.at : 0
    let z = to && to.chapter === from.chapter && block === to.block ? to.at : text.length
    if (word) { a = word.findLast((e) => e <= a) ?? a; z = word.find((e) => e >= z) ?? z }
    const part = text.slice(a, z)
    return part.trim() ? [part] : []
  })
}

// ───────────── How much of a chapter is on the page ─────────────
/** About as many characters as the page may hold at once. All of a long chapter would take more than a gigabyte. */
export const MOST = 4000
/** How far apart the blocks are that a very long chapter may be opened at. */
const APART = 12000
/** A picture costs as much as this many characters. */
const PICTURE = 300
export const weight = (b: BookBlock): number => (b.type === 'image' ? PICTURE : blockText(b).length + 10)
/** The block after the last one that fits, from a place on. */
export function fill(blocks: BookBlock[], from: number, stop: number, most: number, at = 0): number {
  let n = -at
  let i = from
  while (i < stop && (i === from || n < most)) n += weight(blocks[i++])
  return i
}
/** Where to begin so that the pages before a place come out the same each time: the start of the chapter, or, far into a long one, a block that is always the same. */
export function beginFor(blocks: BookBlock[], block: number): number {
  let n = 0
  let start = 0
  let step = 0
  for (let i = 0; i <= Math.min(block, blocks.length - 1); i++) {
    if (Math.floor(n / APART) > step) { step = Math.floor(n / APART); start = i }
    n += weight(blocks[i])
  }
  return start
}
/** A page break at either end would only make an empty page. */
export const pageBreaks = (blocks: BookBlock[]): boolean[] => {
  const first = blocks.findIndex((b) => b.type !== 'break')
  const last = blocks.findLastIndex((b) => b.type !== 'break')
  return blocks.map((b, i) => b.type === 'break' && i > first && i < last)
}

// ───────────── Pages that hold a number of something ─────────────
export type PageUnit = Exclude<BookPage, 'full'>
export interface Count { unit: PageUnit; count: number; /** pages of words end with a sentence */ whole: boolean }
interface Bitten { from: number; weight: number }
const OPENS = /[「『（〈《【〔［“(\s　]/
const COMMA = /[、，,；;：:]/
const CLOSES = /[」』）〉》】〕］”)\s　]/

/** What a text is made of, from its first character on. `line`: only needed for words. */
export function piecesOf(text: string, { unit, whole }: Count, line?: LineText | null): Bitten[] {
  const words: number[] = []
  if (unit === 'words') {
    let at = 0
    line && wordHeads(line).forEach((h, i) => { if (h === i) words.push(at); at += line.tokens[i].surface.length })
    // Numbers, dashes and other things that are no words still have to be somewhere.
    if (!words.length) return [{ from: 0, weight: 0 }]
  }
  if (unit === 'paragraphs') return [{ from: 0, weight: 1 }]
  if (unit === 'words' && !whole) return words.map((w, i) => {
    let from = w
    while (from > 0 && OPENS.test(text[from - 1])) from--
    return { from: i ? from : 0, weight: 1 }
  })
  const sentences = splitSentences(text).filter((s) => unit === 'words' || LETTER.test(text.slice(s.from, s.to)))
  const starts = sentences.map((s) => s.from)
  if (unit === 'phrases') {
    for (const s of sentences) for (let i = s.from; i < s.to; i++) {
      if (!COMMA.test(text[i])) continue
      while (i + 1 < s.to && (CLOSES.test(text[i + 1]) || COMMA.test(text[i + 1]))) i++
      if (LETTER.test(text.slice(i + 1, s.to))) starts.push(i + 1)
    }
    starts.sort((a, b) => a - b)
  }
  if (starts.length) starts[0] = 0
  return starts.map((from, i) => ({ from, weight: unit === 'words' ? words.filter((w) => w >= from && w < (starts[i + 1] ?? Infinity)).length : 1 }))
}
const LETTER = /[\p{L}\p{N}]/u

/** Where the pages of a chapter begin. Always counted from its start, so that they are the same from wherever one comes.
 *  A picture has a page of its own, a heading stays with what follows it, and where the book has a new page there is one here too. */
export function pageStarts(blocks: BookBlock[], c: Count, line: (block: number) => LineText | null | undefined): { block: number; at: number }[] {
  const out: { block: number; at: number }[] = []
  let n = 0
  let force = false
  const start = (block: number, at: number) => { out.push({ block, at }); n = 0; force = false }
  blocks.forEach((b, block) => {
    if (b.type === 'break') { force = out.length > 0; return }
    if (b.type === 'rule') return
    if (b.type === 'image') { start(block, 0); force = true; return }
    const text = blockText(b)
    if (!text.trim()) return
    if (b.type === 'h') { if (!out.length || force || n > 0) start(block, 0); return }
    const own = printed(b.runs)
    for (const p of piecesOf(text, c, line(block))) {
      // Words of whole sentences come as near to the number as they can; everything else is counted exactly.
      const full = c.unit === 'words' && c.whole ? n > 0 && n + p.weight - c.count > c.count - n : n >= c.count
      if (out.length && !force && !(full && p.weight)) { n += p.weight; continue }
      // Kanji are never torn from their reading.
      const at = own.find((r) => p.from > r.from && p.from < r.to)?.to ?? p.from
      if (at >= text.length) continue
      start(block, at)
      n = p.weight
    }
  })
  // Whatever stands before the first text is on the first page.
  if (out.length) out[0] = { block: 0, at: 0 }
  else if (blocks.some((b) => b.type !== 'break')) out.push({ block: 0, at: 0 })
  return out
}
/** The page that a place is on. */
export const pageWith = (starts: { block: number; at: number }[], p: { block: number; at: number }): number =>
  Math.max(0, starts.findLastIndex((s) => s.block < p.block || (s.block === p.block && s.at <= p.at)))

// ───────────── The page itself ─────────────
export interface Shape { vertical: boolean; /** the text, in whole lines and letters */ width: number; height: number; left: number; top: number; size: number; line: number }
export function shapeOf(w: number, h: number, s: { bookDirection: 'vertical' | 'horizontal'; bookSize: number; bookSpacing: number; bookMargin: number; bookLetters?: number; bookLine?: number }): Shape {
  const { bookSize: size, bookMargin: m } = s
  const line = Math.round(size * s.bookSpacing)
  const pitch = size * (1 + (s.bookLetters ?? 0))
  const most = pitch * (s.bookLine ?? 46)
  const vertical = s.bookDirection === 'vertical'
  const side = Math.max(44, w * (0.035 + 0.05 * m + 0.1 * m * m))
  const top = 48 + 56 * m
  const foot = 44 + 40 * m
  const whole = (room: number, unit: number) => Math.max(1, Math.floor(room / unit + 1e-6)) * unit
  const width = vertical ? whole(w - side * 2, line) : whole(Math.min(w - side * 2, most), pitch)
  const height = vertical ? whole(Math.min(h - top - foot, most), pitch) : whole(h - top - foot, line)
  return { vertical, width, height, left: Math.round((w - width) / 2), top: Math.round(top + (h - top - foot - height) / 2), size, line }
}
