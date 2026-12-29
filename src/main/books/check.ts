import type { Book, BookBlock, BookChapter, BookKind, BookMark, BookPatch, BookPlace, BookRun, BookWordKind, BookWords, NewBook } from '@shared/books'
import { blockText, chapterChars } from '@shared/books'
import { UserError } from '../errors'

/** The page made this out of a file from anywhere, so nothing in it is taken on trust: everything is built anew from what is known to be fine. */
const MAX_CHARS = 20e6
const MAX_BLOCKS = 1e6
const KINDS: BookKind[] = ['epub', 'html', 'text', 'paste']

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const wrong = (what: string): never => { throw new UserError('This book could not be added, because something in it makes no sense.', what) }
const object = (v: unknown, what: string): Raw => (isObject(v) ? v : wrong(what))
const list = (v: unknown, max: number, what: string): unknown[] => (Array.isArray(v) && v.length <= max ? v : wrong(what))
const string = (v: unknown, max: number, what: string): string => (typeof v === 'string' && v.length <= max ? v : wrong(what))
const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
/** One line, for a title or a name. */
const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, ' ').trim().slice(0, max) : '')

export const place = (v: unknown): BookPlace | null =>
  isObject(v) && whole(v.chapter, 0, 1e6) && whole(v.block, 0, 1e7) && whole(v.at, 0, 1e9) ? { chapter: v.chapter, block: v.block, at: v.at } : null

function webLink(v: string): string | null {
  if (v.length > 2000) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

/** `picture`: the new name of a picture that came with the source; undefined when there is no such picture */
function runs(v: unknown, picture: (name: string) => string | undefined): BookRun[] {
  return list(v, 200_000, 'runs').map((r): BookRun => {
    if (typeof r === 'string') return string(r, 5e6, 'text')
    const o = object(r, 'run')
    if ('sign' in o) return { sign: picture(string(o.sign, 4000, 'sign')) ?? wrong('sign'), alt: string(o.alt, 4000, 'alt') }
    const to = typeof o.to === 'string' ? webLink(o.to) : place(o.to)
    return {
      text: string(o.text, 5e6, 'text'),
      ...(typeof o.ruby === 'string' && o.ruby ? { ruby: string(o.ruby, 5000, 'ruby') } : {}),
      ...(o.tcy === true ? { tcy: true as const } : {}), ...(o.dots === true ? { dots: true as const } : {}), ...(o.bold === true ? { bold: true as const } : {}),
      ...(to ? { to } : {}),
    }
  })
}

function block(v: unknown, picture: (name: string) => string | undefined): BookBlock {
  const o = object(v, 'block')
  switch (o.type) {
    case 'p': return { type: 'p', runs: runs(o.runs, picture), ...(whole(o.indent, 1, 40) ? { indent: o.indent } : {}), ...(o.align === 'center' || o.align === 'end' ? { align: o.align } : {}) }
    case 'h': return { type: 'h', level: o.level === 1 || o.level === 2 ? o.level : 3, runs: runs(o.runs, picture) }
    case 'image': return {
      type: 'image', image: picture(string(o.image, 4000, 'image')) ?? wrong('image'), alt: string(o.alt, 4000, 'alt'),
      ...(whole(o.width, 1, 30_000) && whole(o.height, 1, 30_000) ? { width: o.width, height: o.height } : {}),
      ...(o.full === true ? { full: true as const } : {}), ...(Array.isArray(o.caption) && o.caption.length ? { caption: runs(o.caption, picture) } : {}),
    }
    case 'rule': case 'break': return { type: o.type }
  }
  return wrong('type')
}

export function checkBook(v: unknown, picture: (name: string) => string | undefined): NewBook & { chars: number[] } {
  const o = object(v, 'book')
  const kind = KINDS.find((k) => k === o.kind) ?? wrong('kind')
  const title = line(o.title, 300)
  if (!title) throw new UserError('Give the book a title.')
  let blocks = 0
  let total = 0
  const chapters = list(o.chapters, 50_000, 'chapters').map((c): BookChapter => {
    const chapter = { blocks: list(object(c, 'chapter').blocks, MAX_BLOCKS, 'blocks').map((b) => block(b, picture)) }
    blocks += chapter.blocks.length
    total += chapterChars(chapter)
    if (blocks > MAX_BLOCKS || total > MAX_CHARS) throw new UserError('This book is too big for Yokuyo.')
    return chapter
  })
  if (!total) throw new UserError('There is no text in this book.')
  const exists = (p: BookPlace | null): p is BookPlace => {
    const b = p && chapters[p.chapter]?.blocks[p.block]
    return !!b && p.at <= blockText(b).length
  }
  // A link to nowhere becomes plain text.
  for (const c of chapters) for (const b of c.blocks) if ('runs' in b) for (const r of b.runs) if (typeof r === 'object' && 'text' in r && typeof r.to === 'object' && !exists(r.to)) delete r.to
  const contents = list(o.contents, 20_000, 'contents').flatMap((e) => {
    const c = object(e, 'contents')
    const at = place(c.place)
    const name = line(c.title, 300)
    return name && exists(at) ? [{ title: name, level: whole(c.level, 1, 6) ? c.level : 1, place: at }] : []
  })
  const cover = o.cover === undefined ? undefined : picture(string(o.cover, 4000, 'cover'))
  return { title, author: line(o.author, 300), kind, contents, chapters, chars: chapters.map(chapterChars), ...(cover ? { cover } : {}) }
}

const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e14
/** Only what may be changed, and only values that make sense. Also for what an older or newer version wrote. */
export function checkPatch(v: unknown, book: Pick<Book, 'chars'>): BookPatch {
  if (!isObject(v)) return {}
  const here = (p: unknown): BookPlace | null => { const at = place(p); return at && at.chapter < book.chars.length ? at : null }
  const out: BookPatch = {}
  const title = line(v.title, 300)
  if (title) out.title = title
  if (typeof v.author === 'string') out.author = line(v.author, 300)
  if (time(v.openedAt)) out.openedAt = v.openedAt
  const at = here(v.place)
  if (at) out.place = at
  if (typeof v.progress === 'number' && Number.isFinite(v.progress)) out.progress = Math.min(1, Math.max(0, v.progress))
  if (typeof v.finished === 'boolean') out.finished = v.finished
  if (Array.isArray(v.marks)) out.marks = v.marks.slice(0, 5000).flatMap((m): BookMark[] => {
    const p = isObject(m) ? here(m.place) : null
    return p && isObject(m) ? [{ place: p, text: line(m.text, 200), at: time(m.at) ? m.at : Date.now() }] : []
  })
  return out
}

export function checkWords(v: unknown): BookWords | null {
  if (!isObject(v) || !whole(v.version, 0, 1e6) || !Array.isArray(v.words) || v.words.length > 500_000) return null
  const words: BookWords['words'] = []
  for (const w of v.words) {
    if (!Array.isArray(w)) return null
    const [surface, form, n, kind] = w as unknown[]
    if (typeof surface !== 'string' || typeof form !== 'string' || surface.length > 200 || form.length > 200 || !whole(n, 0, 1e9) || !whole(kind, 0, 3)) return null
    words.push([surface, form, n, kind as BookWordKind])
  }
  return { version: v.version, words }
}
