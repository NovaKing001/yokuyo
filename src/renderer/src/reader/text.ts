import { blockText, runText, type Book, type BookBlock, type BookChapter, type BookFurigana, type BookPlace, type BookRun, type BookSentence } from '@shared/books'
import { splitSentences } from '@shared/sentences'
import type { LineText } from '@shared/types'
import type { KnownMark } from '@/lib/known'

/** Text that looks the same from end to end. `mark` only where words are cut apart by a reading that belongs to both. */
export interface Bit { text: string; sign?: string; tcy?: true; dots?: true; bold?: true; mark?: KnownMark }
/** Text with one reading above it, or none. */
export interface Unit { ruby?: string; bits: Bit[] }
export interface Piece { mark?: KnownMark; units: Unit[] }
/** Pieces that lead somewhere, or nowhere. */
export interface Stretch { to?: BookPlace | string; pieces: Piece[] }
interface Reading { from: number; to: number; ruby: string }

/** The readings that a book prints, by their place in the text. */
export function printed(runs: BookRun[]): Reading[] {
  let at = 0
  return runs.flatMap((r) => { const from = at; at += runText(r).length; return typeof r !== 'string' && 'ruby' in r && r.ruby ? [{ from, to: at, ruby: r.ruby }] : [] })
}
const meets = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to && b.from < a.to

/** What the page draws for a text. Words and printed readings may overlap in any way: a reading always keeps its whole base,
 *  and a word that only has a part of it is drawn in pieces. */
export function layOut(runs: BookRun[], furigana: BookFurigana, read?: { line: LineText | null; marks: (KnownMark | undefined)[]; hard: boolean[] }): Stretch[] {
  const text = runs.map(runText).join('')
  const parts: { from: number; to: number; run: BookRun }[] = []
  for (const run of runs) { const from = parts.at(-1)?.to ?? 0; const to = from + runText(run).length; if (to > from) parts.push({ from, to, run }) }
  const link = (r: BookRun) => (typeof r !== 'string' && 'to' in r ? r.to : undefined)
  const words: { from: number; to: number }[] = []
  // An analysis of any other text would put everything in the wrong place.
  const line = read?.line && read.line.tokens.map((t) => t.surface).join('') === text ? read.line : null
  line?.tokens.forEach((t) => { const from = words.at(-1)?.to ?? 0; words.push({ from, to: from + t.surface.length }) })
  const hard = (r: { from: number; to: number }) => words.some((w, i) => read?.hard[i] && meets(w, r))

  const own = furigana === 'none' ? [] : printed(runs)
  const readings = furigana === 'unknown' ? own.filter(hard) : [...own]
  if (line && furigana !== 'printed' && furigana !== 'none') {
    // A reading that would cross a link or squeeze over characters set side by side is left out.
    const edges = parts.filter((p) => typeof p.run !== 'string' && (link(p.run) !== undefined || 'tcy' in p.run))
    line.tokens.forEach((t, i) => {
      let at = words[i].from
      for (const f of t.furigana) {
        const r = { from: at, to: (at += f.text.length), ruby: f.ruby ?? '' }
        if (r.ruby && (furigana !== 'unknown' || read?.hard[i]) && !own.some((o) => meets(o, r)) && !edges.some((e) => meets(e, r) && !(r.from >= e.from && r.to <= e.to && link(e.run) !== undefined))) readings.push(r)
      }
    })
    readings.sort((a, b) => a.from - b.from)
  }

  // Characters set side by side stay together, whatever words they belong to.
  const tight = parts.filter((p) => typeof p.run !== 'string' && 'tcy' in p.run && p.run.tcy)
  const cuts = [...new Set([...parts.map((p) => p.from), ...readings.flatMap((r) => [r.from, r.to]), ...words.map((w) => w.from)])]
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
    if (before && reading >= 0 && before.reading === reading) { before.unit.bits.push(bit); if (before.word !== w) before.word = MIXED }
    else units.push({ unit: { ...(reading >= 0 ? { ruby: readings[reading].ruby } : {}), bits: [bit] }, reading, word: w, to: link(run) })
  })

  const out: Stretch[] = []
  let word = MIXED
  const plain = (x: Piece) => !x.mark && x.units.every((u) => u.ruby === undefined && u.bits.every((b) => !b.mark && !b.sign && !b.tcy && !b.dots && !b.bold))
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

// ───────────── The page itself ─────────────
export interface Shape { vertical: boolean; /** the text, in whole lines and characters */ width: number; height: number; left: number; top: number; size: number; line: number }
export function shapeOf(w: number, h: number, s: { bookDirection: 'vertical' | 'horizontal'; bookSize: number; bookSpacing: number; bookMargin: number }): Shape {
  const { bookSize: size, bookMargin: m } = s
  const line = Math.round(size * s.bookSpacing)
  const vertical = s.bookDirection === 'vertical'
  const side = Math.max(44, w * (0.035 + 0.05 * m + 0.1 * m * m))
  const top = 48 + 56 * m
  const foot = 44 + 40 * m
  const whole = (room: number, unit: number) => Math.max(1, Math.floor(room / unit)) * unit
  const width = vertical ? whole(w - side * 2, line) : whole(Math.min(w - side * 2, size * 46), size)
  const height = vertical ? whole(h - top - foot, size) : whole(h - top - foot, line)
  return { vertical, width, height, left: Math.round((w - width) / 2), top: Math.round(top + (h - top - foot - height) / 2), size, line }
}
