import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpenText, List, Pencil, Trash2, X } from 'lucide-react'
import type { Book, BookPlace } from '@shared/books'
import { Button, Dialog, IconButton } from '@/components/ui'
import { useApp } from '@/store/app'
import { Cover } from './Cover'
import { Coverage, NewWords } from './Coverage'
import { allChars, chapterTitle, contentsAt, readText, useBook, useBooksSync } from './store'

function Contents({ book, onOpen, onClose }: { book: Book; onOpen: (p: BookPlace) => void; onClose: () => void }) {
  const list = useRef<HTMLOListElement>(null)
  const now = book.place ? contentsAt(book, book.place) : -1
  const all = allChars(book) || 1
  const sums = book.chars.reduce<number[]>((a, n) => [...a, a[a.length - 1] + n], [0])
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }) }, [])
  return (
    <Dialog title="Contents" onClose={onClose} className="contents-dialog">
      <ol className="book-contents" ref={list}>
        {book.contents.map((c, i) => (
          <li key={i}><button type="button" aria-current={i === now ? 'location' : undefined} style={{ paddingLeft: `${0.8 + (Math.min(c.level, 5) - 1) * 1.3}rem` }} onClick={() => onOpen(c.place)}>
            <span lang="ja">{c.title}</span><span className="time">{Math.floor(((sums[c.place.chapter] ?? 0) / all) * 100)}%</span>
          </button></li>
        ))}
      </ol>
    </Dialog>
  )
}

function Rename({ book, onClose }: { book: Book; onClose: () => void }) {
  const fail = useApp((s) => s.fail)
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author)
  const save = () => { if (!title.trim()) return; onClose(); window.yokuyo.books.update(book.id, { title, author }).catch(fail) }
  return (
    <Dialog title="Rename" onClose={onClose} className="dialog-small" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!title.trim()} onClick={save}>Save</Button></>}>
      <form className="book-names" onSubmit={(e) => { e.preventDefault(); save() }}>
        <label className="field"><span className="field-label">Title</span><input data-autofocus type="text" lang="ja" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span className="field-label">Author</span><input type="text" lang="ja" maxLength={200} value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

export function BookPage({ id }: { id: string }) {
  useBooksSync()
  const { go, fail, toast } = useApp()
  const book = useBook(id)
  const [sheet, setSheet] = useState<'contents' | 'rename' | 'remove' | null>(null)
  if (book === undefined) return <main className="library book-page" />
  const back = <div className="book-back"><Button variant="plain" onClick={() => go({ name: 'books' })}><ArrowLeft size={17} aria-hidden />Your books</Button></div>
  if (!book) return <main className="library book-page">{back}<p>This book is no longer here.</p></main>

  const read = (place?: BookPlace) => go({ name: 'read', id, ...(place ? { place } : {}) })
  const chars = allChars(book)
  const marks = [...book.marks].sort((a, b) => a.place.chapter - b.place.chapter || a.place.block - b.place.block || a.place.at - b.place.at)
  const begun = !!book.place && !book.finished
  return (
    <main className="library book-page">
      {back}
      <section className="book-top">
        <Cover book={book} />
        <div>
          <div className="book-title"><h1 lang="ja">{book.title}</h1>
            <span><IconButton label="Rename" onClick={() => setSheet('rename')}><Pencil size={17} /></IconButton><IconButton label="Remove this book" onClick={() => setSheet('remove')}><Trash2 size={17} /></IconButton></span>
          </div>
          <p className="quiet">{book.author && <><span lang="ja">{book.author}</span> · </>}{(chars < 10_000 ? chars : Math.round(chars / 1000) * 1000).toLocaleString()} characters · {readText(book)}</p>
          <div className="row">
            <Button variant="solid" onClick={() => read(book.finished ? { chapter: 0, block: 0, at: 0 } : undefined)}><BookOpenText size={18} aria-hidden />{book.finished ? 'Read it again' : begun ? 'Continue reading' : 'Start reading'}</Button>
            {book.contents.length > 0 && <Button onClick={() => setSheet('contents')}><List size={18} aria-hidden />Contents</Button>}
          </div>
          <Coverage book={book} size="full" />
        </div>
      </section>

      {marks.length > 0 && (
        <section aria-labelledby="book-marks">
          <h2 id="book-marks">Bookmarks</h2>
          <ul className="book-marks">
            {marks.map((m) => (
              <li key={`${m.place.chapter}:${m.place.block}:${m.place.at}`}>
                <button type="button" onClick={() => read(m.place)}><span lang="ja">{m.text || 'A picture'}</span><span className="quiet" lang="ja">{chapterTitle(book, m.place)}</span></button>
                <IconButton label="Take the bookmark away" onClick={() => window.yokuyo.books.update(id, { marks: book.marks.filter((x) => x !== m) }).catch(fail)}><X size={17} /></IconButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      <NewWords book={book} />

      {sheet === 'contents' && <Contents book={book} onClose={() => setSheet(null)} onOpen={read} />}
      {sheet === 'rename' && <Rename book={book} onClose={() => setSheet(null)} />}
      {sheet === 'remove' && (
        <Dialog title="Remove this book?" onClose={() => setSheet(null)} className="dialog-small" footer={<>
          <Button onClick={() => setSheet(null)}>Keep it</Button>
          <Button variant="solid" onClick={() => { go({ name: 'books' }); window.yokuyo.books.remove(id).then(() => toast(`Removed “${book.title}”`), fail) }}>Remove</Button>
        </>}>
          <p><strong lang="ja">{book.title}</strong></p>
          <p>Your place in it and its bookmarks are deleted too. The words you marked keep their status, and the file you added stays where it is.</p>
        </Dialog>
      )}
    </main>
  )
}
