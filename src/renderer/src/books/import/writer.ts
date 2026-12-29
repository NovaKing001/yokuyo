import { runText, type BookBlock, type BookPlace, type BookRun, type BookText } from '@shared/books'

/** Where something is while the book is being made: links still say what the file says. */
export interface Spot { block: number; at: number }
/** One file of a book, or one chapter of a text. `to` of its runs is still the address from the file. */
export interface Part { blocks: BookBlock[]; ids: Map<string, Spot> }
export type Style = Omit<BookText, 'text' | 'ruby' | 'to'> & { to?: string }
export interface Box { type: 'p' | 'h'; level: 1 | 2 | 3; indent: number; align?: 'center' | 'end' }
export interface Drawing { image: string; alt: string; width: number; height: number; /** stands for a character */ sign: boolean }

const WIDE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\ud840-\ud8ff\udc00-\udfff]/
/** What a file may hold but nobody sees. */
const UNSEEN = /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\ufff9-\uffff]/g
const drawing = (r: BookRun | Drawing): r is Drawing => typeof r === 'object' && 'image' in r

export const plainText = (runs: BookRun[]): string => runs.map(runText).join('')

/** Puts blocks together, piece by piece. */
export class Writer {
  readonly blocks: BookBlock[] = []
  readonly ids = new Map<string, Spot>()
  private runs: (BookRun | Drawing)[] = []
  private length = 0
  private last = ''
  /** ideographic spaces at the beginning, which are how a file writes an indent */
  private lead = 0
  private space: '' | ' ' | '\n' = ''
  private waiting: { id: string; at: number }[] = []

  get empty(): boolean { return !this.runs.length }

  id(name: string): void {
    if (name && name.length < 500) this.waiting.push({ id: name, at: this.length })
  }

  /** `keep`: spaces as they are, for a file in which they mean something */
  text(raw: string, style: Style = {}, ruby?: string, keep = false): void {
    const text = raw.replace(UNSEEN, '')
    if (keep) return this.add(text, style, ruby)
    for (const piece of text.split(/([ \t\r\n\f\u00a0\u2002\u2003]+)/)) {
      if (!piece) continue
      if (/^[ \t\r\n\f\u00a0\u2002\u2003]/.test(piece)) {
        this.space = this.space === '\n' || /[\r\n]/.test(piece) ? '\n' : ' '
        continue
      }
      // A line of the file that ends within a Japanese sentence is no space.
      if (this.space && this.length && !(this.space === '\n' && WIDE.test(this.last) && WIDE.test(piece[0]))) this.add(' ', { ...style, tcy: undefined })
      this.space = ''
      this.add(piece, style, ruby)
    }
  }

  private add(raw: string, style: Style, ruby?: string): void {
    let text = raw
    if (!this.runs.length) {
      text = raw.replace(/^\u3000+/, '')
      this.lead += raw.length - text.length
    }
    if (!text) return
    const run: BookText = { text }
    if (ruby) run.ruby = ruby
    if (style.tcy) run.tcy = true
    if (style.dots) run.dots = true
    if (style.bold) run.bold = true
    if (style.to) run.to = style.to
    this.length += text.length
    this.last = text[text.length - 1]
    const before = this.runs.at(-1)
    if (Object.keys(run).length === 1) {
      if (typeof before === 'string') this.runs[this.runs.length - 1] = before + text
      else this.runs.push(text)
      return
    }
    if (!ruby && !run.tcy && typeof before === 'object' && 'text' in before && !before.ruby && !before.tcy && before.dots === run.dots && before.bold === run.bold && before.to === run.to) before.text += text
    else this.runs.push(run)
  }

  draw(d: Drawing): void {
    if (this.space === ' ' && this.length) this.add(' ', {})
    this.space = ''
    this.runs.push(d)
    this.length += 1
    this.last = '〓'
  }

  /** Ends the paragraph. `blank`: an empty one counts as an empty line. */
  end(box: Box, blank = false): void {
    const { runs, waiting, lead } = this
    this.runs = []
    this.length = this.lead = 0
    this.last = this.space = ''
    this.waiting = []
    const seen = runs.some((r) => (drawing(r) ? r.sign : runText(r).trim()))
    const index = this.blocks.length
    if (seen) {
      const out: BookRun[] = []
      const apart: Drawing[] = []
      for (const r of runs) if (!drawing(r)) out.push(r); else if (r.sign) out.push({ sign: r.image, alt: r.alt }); else apart.push(r)
      const tail = out.at(-1)
      if (typeof tail === 'string') { const cut = tail.replace(/[ \u3000]+$/, ''); if (cut) out[out.length - 1] = cut; else out.pop() }
      const indent = box.indent + Math.max(0, lead - 1)
      this.blocks.push(box.type === 'h' ? { type: 'h', level: box.level, runs: out } : { type: 'p', runs: out, ...(indent ? { indent: Math.min(20, indent) } : {}), ...(box.align ? { align: box.align } : {}) })
      for (const d of apart) this.image(d)
    } else {
      for (const r of runs) if (drawing(r)) this.image(r)
      if (blank && !runs.length) this.blank()
    }
    // A mark at the end of nothing belongs to what comes next.
    if (this.blocks.length > index) for (const { id, at } of waiting) { if (!this.ids.has(id)) this.ids.set(id, { block: index, at }) }
    else this.waiting = waiting.map(({ id }) => ({ id, at: 0 }))
  }

  private image(d: Drawing): void {
    this.blocks.push({ type: 'image', image: d.image, alt: d.alt, ...(d.width && d.height ? { width: d.width, height: d.height } : {}) })
  }
  /** One empty line is enough, and none at the beginning. */
  private blank(): void {
    const before = this.blocks.at(-1)
    if (before?.type === 'p' && before.runs.length) this.blocks.push({ type: 'p', runs: [] })
  }
  rule(): void { this.blocks.push({ type: 'rule' }) }
  fresh(): void { if (this.blocks.length && this.blocks.at(-1)?.type !== 'break') this.blocks.push({ type: 'break' }) }
  caption(runs: BookRun[]): boolean {
    const image = this.blocks.at(-1)
    if (image?.type !== 'image' || !runs.length) return false
    image.caption = runs
    return true
  }

  finish(): Part {
    const { blocks, ids } = this
    while (blocks.length && (blocks.at(-1)!.type === 'break' || (blocks.at(-1)!.type === 'p' && !plainText((blocks.at(-1) as { runs: BookRun[] }).runs)))) blocks.pop()
    for (const { id } of this.waiting) if (!ids.has(id) && blocks.length) ids.set(id, { block: blocks.length - 1, at: 0 })
    const tidy = (runs: BookRun[]): void => runs.forEach((r) => {
      if (typeof r !== 'object' || !('text' in r)) return
      // More than a few characters don't fit side by side.
      if (r.tcy && [...r.text].length > 4) delete r.tcy
    })
    for (const b of blocks) if ('runs' in b) tidy(b.runs)
    // Pictures alone in a chapter are plates or the cover.
    if (blocks.length && blocks.every((b) => b.type === 'image' || b.type === 'break')) for (const b of blocks) if (b.type === 'image') b.full = true
    for (const [id, s] of ids) if (s.block >= blocks.length) blocks.length ? ids.set(id, { block: blocks.length - 1, at: 0 }) : ids.delete(id)
    return { blocks, ids }
  }
}

/** Puts parts together to the chapters of a book: long ones are cut, and links and contents find their places. */
export interface Chapters {
  chapters: { blocks: BookBlock[] }[]
  /** null when there is nothing after it any more */
  find(part: number, id?: string): BookPlace | null
}
const LONG = 20_000
export function assemble(parts: Part[], long = LONG): Chapters {
  const chapters: { blocks: BookBlock[] }[] = []
  /** for each part: where each of its chapters begins */
  const starts: { chapter: number; from: number }[][] = []
  for (const { blocks } of parts) {
    const mine: { chapter: number; from: number }[] = []
    let from = 0
    let chars = 0
    let heading = -1
    let before = 0
    const cut = (to: number): void => {
      if (to <= from) return
      mine.push({ chapter: chapters.length, from })
      chapters.push({ blocks: blocks.slice(from, to) })
      from = to
    }
    blocks.forEach((b, i) => {
      const n = 'runs' in b ? plainText(b.runs).length : 0
      if (chars && chars + n > long) {
        // Better before a heading that isn't far back than in the middle of a scene.
        const at = heading > from && before > long / 2 ? heading : i
        cut(at)
        chars = blocks.slice(at, i).reduce((s, x) => s + ('runs' in x ? plainText(x.runs).length : 0), 0)
        heading = -1
      }
      if (b.type === 'h' && blocks[i - 1]?.type !== 'h') { heading = i; before = chars }
      chars += n
    })
    cut(blocks.length)
    starts.push(mine)
  }
  return {
    chapters,
    find(part, id) {
      const spot = id ? parts[part]?.ids.get(id) : undefined
      for (let p = part; p < parts.length; p++) {
        const all = starts[p]
        if (!all.length) continue
        if (p > part || !spot) return { chapter: all[0].chapter, block: 0, at: 0 }
        const s = all.findLast((x) => x.from <= spot.block) ?? all[0]
        const block = spot.block - s.from
        const b = chapters[s.chapter].blocks[block]
        return { chapter: s.chapter, block, at: Math.min(spot.at, 'runs' in b ? plainText(b.runs).length : 0) }
      }
      return null
    },
  }
}

/** Gives every link its place; one that leads nowhere becomes plain text. */
export function resolveLinks(parts: Part[], to: (part: number, href: string) => BookPlace | string | null): void {
  parts.forEach(({ blocks }, i) => {
    for (const b of blocks) for (const runs of 'runs' in b ? [b.runs] : b.type === 'image' && b.caption ? [b.caption] : []) for (const r of runs) {
      if (typeof r !== 'object' || !('text' in r) || typeof r.to !== 'string') continue
      const place = to(i, r.to)
      if (place) r.to = place
      else delete r.to
    }
  })
}

/** Contents for a book that has none: its headings. */
export function headings(chapters: { blocks: BookBlock[] }[], deepest = 3): { title: string; level: number; place: BookPlace }[] {
  const all = chapters.flatMap((c, chapter) => c.blocks.flatMap((b, block) => (b.type === 'h' && b.level <= deepest && plainText(b.runs).trim() ? [{ title: plainText(b.runs).trim(), level: b.level as number, place: { chapter, block, at: 0 } }] : [])))
  const top = Math.min(...all.map((h) => h.level))
  return all.map((h) => ({ ...h, level: h.level - top + 1 }))
}
