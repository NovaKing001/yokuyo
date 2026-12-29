import { useEffect } from 'react'
import { create } from 'zustand'
import type { BookSource } from '@shared/types'
import type { Book, BookPlace, NewBook } from '@shared/books'
import { message, plural } from '@/lib/format'
import { useApp } from '@/store/app'

type TextSource = Extract<BookSource, { kind: 'html' | 'text' }>
/** A file that may have been read the wrong way; the learner looks at it before it is added. */
export interface Asking { source: TextSource; book: NewBook; doubt: { encoding: boolean; page: boolean }; answer: (book: NewBook | null) => void }
interface BooksState {
  books: Book[] | null
  /** the file that is becoming a book */
  adding: { name: string; at: number; of: number } | null
  asking: Asking | null
  /** a text for the dialog that adds pasted text; null while that is closed */
  pasting: string | null
}

/** Every book, kept up to date by the main process. Loaded when a page first needs it. */
export const useBooks = create<BooksState>(() => ({ books: null, adding: null, asking: null, pasting: null }))
export const useBook = (id: string): Book | null | undefined => useBooks((s) => (s.books ? s.books.find((b) => b.id === id) ?? null : undefined))

let following: Promise<void> | null = null
function follow(): Promise<void> {
  following ??= (async () => {
    window.yokuyo.books.onChange((books) => useBooks.setState({ books }))
    const books = await window.yokuyo.books.list()
    // A change that came in the meantime is newer.
    if (!useBooks.getState().books) useBooks.setState({ books })
  })()
  following.catch((e: unknown) => { following = null; useApp.getState().fail(e) })
  return following
}
/** Loads the books and follows them. Call it from every page that shows one. */
export function useBooksSync(): void { useEffect(() => { follow().catch(() => {}) }, []) }

const total = (chars: number[]): number => chars.reduce((n, c) => n + c, 0)
/** Whether the same file was added before. */
async function already(book: NewBook): Promise<Book | undefined> {
  const { chapterChars } = await import('@shared/books')
  const n = total(book.chapters.map(chapterChars))
  return useBooks.getState().books?.find((b) => b.title === book.title && b.author === book.author && b.kind === book.kind && total(b.chars) === n)
}

const ask = (source: TextSource, book: NewBook, doubt: Asking['doubt']): Promise<NewBook | null> =>
  new Promise((done) => {
    // The question is on the page with the books, whatever is open now.
    useApp.getState().go({ name: 'books' })
    useBooks.setState({ asking: { source, book, doubt, answer: (b) => { useBooks.setState({ asking: null }); done(b) } } })
  })

let queue: Promise<void> = Promise.resolve()
/** Turns files into books and says how it went; asks for files when it isn't given any. Also for files dropped on the window. */
export function addBooks(paths?: string[]): Promise<void> {
  // One after the other: a second drop waits for the first.
  queue = queue.then(() => add(paths)).catch((e: unknown) => useApp.getState().fail(e)).finally(() => useBooks.setState({ adding: null }))
  return queue
}
async function add(paths?: string[]): Promise<void> {
  const api = window.yokuyo.books
  const app = useApp.getState()
  // One file at a time where that is possible, so that never more than one book is in the memory of the page.
  const picked = paths ? null : await api.read()
  const count = paths?.length ?? picked!.length
  if (!count) return
  await follow()
  const { makeBook } = await import('./import')
  const added: Book[] = []
  const known: Book[] = []
  const failed: string[] = []
  for (let i = 0; i < count; i++) {
    const name = paths?.[i].split(/[\\/]/).pop() ?? picked![i].name
    useBooks.setState({ adding: { name, at: i + 1, of: count } })
    let source: BookSource | undefined
    try {
      source = paths ? (await api.read([paths[i]]))[0] : picked![i]
      // Nothing keeps the text of a file that is done.
      if (picked) picked[i] = { id: source.id, name, kind: 'error', error: '' }
      if (source.kind === 'error') throw new Error(source.error)
      const made = await makeBook(source)
      const book = source.kind !== 'epub' && (made.doubt.encoding || made.doubt.page) ? await ask(source, made.book, made.doubt) : made.book
      if (!book) { await api.forget(source.id); continue }
      const twin = await already(book)
      if (twin) { known.push(twin); await api.forget(source.id) } else added.push(await api.save(book, source.id))
    } catch (e) {
      failed.push(`${name}: ${message(e)}`)
      if (source && source.kind !== 'error') await api.forget(source.id).catch(() => {})
    }
  }
  const { go, route } = useApp.getState()
  const show = route.name === 'books' ? undefined : { label: 'Show', run: () => go({ name: 'books' }) }
  const words = [
    added.length === 1 ? `Added “${added[0].title}”` : added.length ? `Added ${plural(added.length, 'book')}` : '',
    known.length === 1 ? `“${known[0].title}” is in your books already` : known.length ? `${plural(known.length, 'book')} ${added.length ? 'were' : 'are'} in your books already` : '',
  ].filter(Boolean).join('. ')
  const one = added.length + known.length === 1 ? added[0] ?? known[0] : null
  if (words) app.toast(words, added.length ? 'good' : 'info', one ? { label: 'Read', run: () => go({ name: 'read', id: one.id }) } : show, one ? show : undefined)
  if (failed.length) app.toast(failed.length === 1 ? failed[0] : `${plural(failed.length, 'file')} could not be added. ${failed.join(' ')}`, 'error')
}

export const readShare = (b: Book): number => Math.min(99, Math.max(1, Math.floor(b.progress * 100)))
export const readText = (b: Book): string => (b.finished ? 'Finished' : b.place || b.progress ? `${readShare(b)}% read` : 'Not started')
export const allChars = (b: Book): number => total(b.chars)

const before = (a: BookPlace, b: BookPlace): number => a.chapter - b.chapter || a.block - b.block || a.at - b.at
/** Where a place is in the contents; -1 in front of the first entry. */
export function contentsAt(b: Pick<Book, 'contents'>, place: BookPlace): number {
  let found = -1
  b.contents.forEach((c, i) => { if (before(c.place, place) <= 0 && (found < 0 || before(c.place, b.contents[found].place) >= 0)) found = i })
  return found
}
/** The chapter of a place with what it belongs to: 上 先生と私, 一 */
export function chapterTitle(b: Pick<Book, 'contents'>, place: BookPlace): string {
  const names: string[] = []
  let level = Infinity
  for (let i = contentsAt(b, place); i >= 0 && level > 1; i--) {
    const c = b.contents[i]
    if (c.level < level) { names.unshift(c.title); level = c.level }
  }
  return names.join(', ')
}
