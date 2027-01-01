import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { move } from '../move'
import type { BookSource, YokuyoApi } from '@shared/types'
import { blockText, type Book, type BookChapter, type BookPatch } from '@shared/books'
import { UserError, errorDetail, plainMessage } from '../errors'
import { readJson, serial, writeJson } from '../store'
import { checkBook, checkPatch, checkWords } from './check'
import { ENCODINGS, decode } from './decode'
import { readEpub } from './epub'

type Api = Omit<YokuyoApi['books'], 'onChange'>
/** What never changes about a book; the rest is in a small file of its own, so that turning a page writes little. */
type Info = Pick<Book, 'id' | 'kind' | 'cover' | 'addedAt' | 'contents' | 'chars' | 'title' | 'author'> & { version: 1 }
const STATE = ['title', 'author', 'openedAt', 'place', 'progress', 'finished', 'marks'] as const satisfies (keyof BookPatch)[]

interface Source { path: string; dir?: string; pictures: Map<string, string> }

const MAX_TEXT = 40 * 1024 * 1024
const ID = /^[0-9a-f]{12}$/
const IMAGE = /^(?:cover|p\d{1,6})\.(png|jpg|gif|webp|svg)$/
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }
const GONE = 'This book is no longer here.'
/** Matches whatever the case of the letters is, without moving any place in the text. */
const plain = (s: string): string => { const l = s.toLowerCase(); return l.length === s.length ? l : s }

/** Stores books in <dir>/<id>/: info.json, state.json, words.json, one JSON per chapter and the pictures. */
export class Books implements Api {
  private books = new Map<string, Book>()
  private sources = new Map<string, Source>()
  private telling?: NodeJS.Timeout
  /** books whose state is waiting to be written */
  private dirty = new Set<string>()

  /** `shrink`: makes a small JPEG of a cover, so that a shelf of them takes little memory */
  constructor(private readonly dir: string, private readonly changed: (all: Book[]) => void, private readonly shrink: (bytes: Buffer) => Buffer | null = () => null) {}

  /** Half-made books and files that were being added; a finished book is moved out of here in one step. */
  private get work(): string { return join(this.dir, '.work') }
  private at(id: string, ...rest: string[]): string { return join(this.dir, id, ...rest) }

  async load(): Promise<void> {
    await rm(this.work, { recursive: true, force: true }).catch((e: unknown) => console.warn('Could not clear the work folder of the books', e))
    const names = await readdir(this.dir).catch(() => [] as string[])
    for (const id of names.filter((n) => ID.test(n))) {
      const info = await readJson<Info>(this.at(id, 'info.json'))
      if (!info || !Array.isArray(info.chars) || !Array.isArray(info.contents) || typeof info.title !== 'string') continue
      const { version: _, ...rest } = info
      this.books.set(id, { progress: 0, marks: [], ...rest, id, ...checkPatch(await readJson(this.at(id, 'state.json')), info) })
    }
  }

  private get(id: string): Book {
    const book = this.books.get(id)
    if (!book) throw new UserError(GONE)
    return book
  }

  /** A new place comes with every page that is turned, so those are told together. */
  private tell(soon = false): void {
    if (soon) {
      this.telling ??= setTimeout(() => this.tell(), 400)
      this.telling.unref()
      return
    }
    clearTimeout(this.telling)
    this.telling = undefined
    this.changed([...this.books.values()])
  }

  list = async (): Promise<Book[]> => [...this.books.values()]

  read: Api['read'] = async (paths = []) => {
    const out: BookSource[] = []
    for (const path of paths) {
      const id = randomUUID()
      const name = basename(path)
      const dir = join(this.work, id)
      try {
        const file = await stat(path)
        if (file.isDirectory()) throw new UserError('This is a folder. Choose the files in it.')
        if (/\.epub$/i.test(name)) {
          const { files, images, pictures } = await readEpub(path, dir)
          this.sources.set(id, { path, dir, pictures })
          out.push({ id, name, kind: 'epub', files, images })
          continue
        }
        const markup = /\.(x?html?|xht)$/i.test(name)
        if (!markup && !/\.(txt|text|md)$/i.test(name)) throw new UserError('Yokuyo can’t read this kind of file. Choose an EPUB, HTML or text file.')
        if (file.size > MAX_TEXT) throw new UserError('This file is too big for a book.')
        const { text, encoding } = decode(await readFile(path), markup)
        this.sources.set(id, { path, pictures: new Map() })
        out.push({ id, name, kind: markup ? 'html' : 'text', text, encoding })
      } catch (e) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
        if (!(e instanceof UserError)) console.error(`Could not read ${path}`, e)
        out.push({ id, name, kind: 'error', error: plainMessage(e) })
      }
    }
    return out
  }

  decode: Api['decode'] = async (sourceId, encoding) => {
    const source = this.sources.get(sourceId)
    if (!source || !ENCODINGS.some((e) => e === encoding)) throw new UserError('This file isn’t open anymore. Add it again.')
    return new TextDecoder(encoding).decode(await readFile(source.path))
  }

  save: Api['save'] = async (raw, sourceId) => {
    const source = sourceId === undefined ? undefined : this.sources.get(sourceId)
    if (sourceId !== undefined && !source) throw new UserError('This file isn’t open anymore. Add it again.')
    // Pictures get names of our own, and only the ones that are used are kept.
    const used = new Map<string, string>()
    const picture = (name: string): string | undefined => {
      const from = source?.pictures.get(name)
      if (from && !used.has(name)) used.set(name, `p${used.size}${extname(from)}`)
      return used.get(name)
    }
    const { chapters, cover, ...rest } = checkBook(raw, picture)
    const id = randomUUID().replace(/-/g, '').slice(0, 12)
    const work = join(this.work, id)
    try {
      await mkdir(work, { recursive: true })
      for (const [name, to] of used) await copyFile(source!.pictures.get(name)!, join(work, to))
      const small = cover && !cover.endsWith('.svg') ? this.small(await readFile(join(work, cover))) : null
      if (small) await writeFile(join(work, 'cover.jpg'), small)
      for (const [i, c] of chapters.entries()) await writeFile(join(work, `${i}.json`), JSON.stringify(c))
      const info: Info = { version: 1, id, addedAt: Date.now(), ...rest, ...(cover ? { cover: small ? 'cover.jpg' : cover } : {}) }
      await writeFile(join(work, 'info.json'), JSON.stringify(info))
      await move(work, this.at(id))
      const { version: _, ...book } = info
      this.books.set(id, { ...book, progress: 0, marks: [] })
    } catch (e) {
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
      throw e instanceof UserError ? e : new UserError(plainMessage(e), errorDetail(e))
    }
    if (sourceId !== undefined) await this.forget(sourceId)
    this.tell()
    return this.get(id)
  }

  private small(bytes: Buffer): Buffer | null {
    try { return this.shrink(bytes) } catch { return null }
  }

  forget: Api['forget'] = async (sourceId) => {
    const source = this.sources.get(sourceId)
    this.sources.delete(sourceId)
    if (source?.dir) await rm(source.dir, { recursive: true, force: true }).catch(() => undefined)
  }

  chapter: Api['chapter'] = async (id, index) => {
    const book = this.get(id)
    if (!Number.isInteger(index) || index < 0 || index >= book.chars.length) throw new UserError('This chapter is not in the book.')
    const chapter = await readJson<BookChapter>(this.at(id, `${index}.json`))
    if (!Array.isArray(chapter?.blocks)) throw new UserError('This chapter can’t be read anymore. Remove the book and add it again.')
    return chapter
  }

  update: Api['update'] = async (id, patch) => {
    const now = this.get(id)
    const clean = checkPatch(patch, now)
    const book: Book = { ...now, ...clean }
    this.books.set(id, book)
    this.tell(Object.keys(clean).every((k) => k === 'place' || k === 'progress' || k === 'openedAt'))
    // While one write is under way the next one waits, and takes everything that changed meanwhile.
    if (!this.dirty.has(id)) {
      this.dirty.add(id)
      await serial(`books:${id}`, async () => {
        this.dirty.delete(id)
        const b = this.books.get(id)
        if (b) await writeJson(this.at(id, 'state.json'), Object.fromEntries(STATE.map((k) => [k, b[k]])))
      })
    }
    return this.books.get(id) ?? book
  }

  remove: Api['remove'] = async (id) => {
    this.get(id)
    this.books.delete(id)
    this.tell()
    await serial(`books:${id}`, async () => {
      // Out of the way in one step, so that half a book is never left.
      const to = join(this.work, `gone-${id}`)
      await mkdir(this.work, { recursive: true })
      await move(this.at(id), to)
      await rm(to, { recursive: true, force: true })
    })
  }

  search: Api['search'] = async (id, text) => {
    const book = this.get(id)
    const wanted = plain(String(text).trim())
    const out: Awaited<ReturnType<Api['search']>> = []
    if (!wanted || wanted.length > 200) return out
    for (let chapter = 0; chapter < book.chars.length; chapter++) {
      if (!book.chars[chapter]) continue
      const { blocks } = await this.chapter(id, chapter)
      for (const [block, b] of blocks.entries()) {
        const t = blockText(b)
        const low = plain(t)
        for (let at = low.indexOf(wanted); at >= 0; at = low.indexOf(wanted, at + wanted.length)) {
          const end = at + wanted.length
          out.push({ place: { chapter, block, at }, before: t.slice(Math.max(0, at - 24), at), hit: t.slice(at, end), after: t.slice(end, end + 40) })
          if (out.length >= 200) return out
        }
      }
    }
    return out
  }

  words: Api['words'] = async (id) => {
    this.get(id)
    return checkWords(await readJson(this.at(id, 'words.json')))
  }

  saveWords: Api['saveWords'] = async (id, words) => {
    const clean = checkWords(words)
    if (!clean) throw new UserError('The words of this book could not be saved.')
    await serial(`books:${id}`, async () => {
      if (this.books.has(id)) await writeJson(this.at(id, 'words.json'), clean)
    })
  }

  /** For media://book/<id>/<name> */
  image(id: string, name: string): { path: string; type: string } | null {
    const ext = IMAGE.exec(name)?.[1]
    return ext && this.books.has(id) ? { path: this.at(id, name), type: TYPES[ext] } : null
  }
}
