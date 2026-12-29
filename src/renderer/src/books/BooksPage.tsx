import { useMemo, useState } from 'react'
import { BookPlus, ClipboardPaste, Search } from 'lucide-react'
import { blockText, type Book, type NewBook } from '@shared/books'
import { Button, Dialog, Select, Segmented } from '@/components/ui'
import { useLocal } from '@/lib/hooks'
import { useApp } from '@/store/app'
import { Cover } from './Cover'
import { Coverage } from './Coverage'
import { addBooks, chapterTitle, readShare, readText, useBooks, useBooksSync, type Asking } from './store'

type Sort = 'recent' | 'added' | 'title' | 'author'
const SORTS: { value: Sort; label: string }[] = [{ value: 'recent', label: 'Last opened' }, { value: 'added', label: 'Newest first' }, { value: 'title', label: 'Title' }, { value: 'author', label: 'Author' }]

export function sortBooks(books: Book[], query: string, sort: Sort): Book[] {
  const q = query.trim().normalize('NFKC').toLowerCase()
  const by: Record<Sort, (a: Book, b: Book) => number> = {
    recent: (a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt),
    added: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title, 'ja'),
    // the ones without an author come last
    author: (a, b) => Number(!a.author) - Number(!b.author) || a.author.localeCompare(b.author, 'ja') || a.title.localeCompare(b.title, 'ja'),
  }
  return books.filter((b) => !q || `${b.title}\n${b.author}`.normalize('NFKC').toLowerCase().includes(q)).sort(by[sort] ?? by.recent)
}

export function PasteDialog({ text: given, onClose }: { text: string; onClose: () => void }) {
  const { go, fail } = useApp()
  const [title, setTitle] = useState('')
  const [text, setText] = useState(given)
  const [busy, setBusy] = useState(false)
  const first = text.split('\n').find((l) => l.trim())?.replace(/《[^》]*》|｜/g, '').trim() ?? ''
  const fallback = [...first].slice(0, 30).join('') + ([...first].length > 30 ? '…' : '')
  const save = async () => {
    setBusy(true)
    try {
      const { textToBook } = await import('./import')
      const book = await window.yokuyo.books.save(textToBook(text, title.trim() || fallback, 'paste'))
      onClose()
      go({ name: 'read', id: book.id })
    } catch (e) { fail(e); setBusy(false) }
  }
  return (
    <Dialog title="Paste text" onClose={onClose} className="paste-dialog" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!first || busy} onClick={save}>Add and read</Button></>}>
      <label className="field"><span className="field-label">Text</span><textarea data-autofocus lang="ja" rows={11} value={text} spellCheck={false} placeholder="An article, a song or a chapter. Furigana can be written like this: 漢字《かんじ》" onChange={(e) => setText(e.target.value)} /></label>
      <label className="field"><span className="field-label">Title</span><input type="text" lang="ja" maxLength={200} value={title} placeholder={fallback || 'Taken from the first line'} onChange={(e) => setTitle(e.target.value)} /></label>
    </Dialog>
  )
}

const ENCODINGS = [{ value: 'utf-8', label: 'Unicode (UTF-8)' }, { value: 'shift_jis', label: 'Shift JIS' }, { value: 'euc-jp', label: 'EUC-JP' }, { value: 'iso-2022-jp', label: 'ISO-2022-JP' }, { value: 'utf-16le', label: 'UTF-16' }, { value: 'utf-16be', label: 'UTF-16, big-endian' }, { value: 'windows-1252', label: 'Western European' }]

/** Shows how a file would begin when it isn't certain that it was read well. */
function CheckDialog({ asking: { source, doubt, answer, book: first } }: { asking: Asking }) {
  const fail = useApp((s) => s.fail)
  const [encoding, setEncoding] = useState(source.encoding)
  const [whole, setWhole] = useState(false)
  const [made, setMade] = useState<{ book: NewBook; text?: string }>({ book: first })
  const [busy, setBusy] = useState(false)
  const again = async (nextEncoding: string, nextWhole: boolean) => {
    setEncoding(nextEncoding)
    setWhole(nextWhole)
    setBusy(true)
    try {
      const { makeBook } = await import('./import')
      const text = nextEncoding === source.encoding ? source.text : nextEncoding === encoding && made.text !== undefined ? made.text : await window.yokuyo.books.decode(source.id, nextEncoding)
      setMade({ text, book: (await makeBook(source, { text, wholePage: nextWhole })).book })
    } catch (e) { fail(e) }
    setBusy(false)
  }
  const start = useMemo(() => {
    let out = ''
    for (const c of made.book.chapters) for (const b of c.blocks) if (out.length < 400) out += `${blockText(b)}\n`
    return out.slice(0, 400).trim()
  }, [made])
  return (
    <Dialog title="Does this look right?" onClose={() => answer(null)} footer={<><Button onClick={() => answer(null)}>Don’t add it</Button><Button variant="solid" disabled={busy || !start} onClick={() => answer(made.book)}>Add it</Button></>}>
      <p>{doubt.encoding ? 'Yokuyo had to guess how the letters in this file are stored. If they make no sense, choose another way to read them.' : 'Yokuyo is not sure which part of this page is the text you want.'}</p>
      <div className="row">
        {doubt.encoding && <Select label="Read the letters as" value={encoding} onChange={(e) => again(e, whole)} options={ENCODINGS} />}
        {(doubt.page || (doubt.encoding && source.kind === 'html')) && <Segmented label="Part of the page" value={whole ? 'whole' : 'main'} onChange={(v) => again(encoding, v === 'whole')} options={[{ value: 'main', label: 'Main text' }, { value: 'whole', label: 'Whole page' }]} />}
      </div>
      <div className="book-sample"><strong lang="ja">{made.book.title}</strong><p lang="ja">{start || 'There is no text here.'}</p></div>
      <p className="quiet">{source.name}</p>
    </Dialog>
  )
}

function Continue({ book }: { book: Book }) {
  const go = useApp((s) => s.go)
  const chapter = book.place ? chapterTitle(book, book.place) : ''
  return (
    <section className="continue" aria-label="Continue where you left off">
      <button type="button" className="continue-main book-continue" onClick={() => go({ name: 'read', id: book.id })}>
        <Cover book={book} />
        <span className="continue-text">
          <small>Continue where you left off</small>
          <strong lang="ja">{book.title}</strong>
          <span className="continue-meta"><span lang="ja">{[book.author, chapter].filter(Boolean).join(' · ')}</span><span className="continue-pos">{readText(book)}</span></span>
          <span className="continue-bar" aria-hidden><span style={{ width: `${readShare(book)}%` }} /></span>
          <Coverage book={book} size="line" />
        </span>
      </button>
    </section>
  )
}

export function BooksPage() {
  useBooksSync()
  const go = useApp((s) => s.go)
  const { books, adding, asking, pasting } = useBooks()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useLocal<Sort>('yokuyo.bookSort', 'recent')
  const shown = useMemo(() => sortBooks(books ?? [], query, sort), [books, query, sort])
  const last = useMemo(() => sortBooks((books ?? []).filter((b) => b.openedAt && !b.finished), '', 'recent')[0], [books])
  return (
    <main className="library books">
      <section className="intake" aria-label="Add something to read">
        <div className="books-head">
          <h1>Your books</h1>
          <div className="row">
            <Button variant="solid" disabled={!!adding} onClick={() => addBooks()}><BookPlus size={18} aria-hidden />Add a book</Button>
            <Button onClick={() => useBooks.setState({ pasting: '' })}><ClipboardPaste size={18} aria-hidden />Paste text</Button>
          </div>
        </div>
        <p className="quiet" role="status">{adding ? <>Adding <span lang="ja">{adding.name}</span>{adding.of > 1 && ` (${adding.at} of ${adding.of})`}</> : 'EPUB, HTML and text files. You can also drop them anywhere on the window.'}</p>
      </section>

      {last && <Continue book={last} />}

      {books && books.length > 0 && (
        <section className="shelf" aria-labelledby="books-title">
          <div className="shelf-head">
            <h2 id="books-title">All books</h2>
            {books.length > 1 && (
              <div className="shelf-tools">
                <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Search your books</span><input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
                <Select hideLabel label="Sort by" value={sort} onChange={(v) => setSort(v as Sort)} options={SORTS} />
              </div>
            )}
          </div>
          {shown.length > 0 ? (
            <ul className="book-grid">
              {shown.map((b) => (
                <li key={b.id}>
                  <button type="button" className="book-open" title={b.title} onClick={() => go({ name: 'book', id: b.id })}>
                    <Cover book={b} />
                    <strong lang="ja">{b.title}</strong>
                    <span className="quiet">{readText(b)}</span>
                  </button>
                  <Coverage book={b} size="short" />
                </li>
              ))}
            </ul>
          ) : <p className="quiet">No book matches. <Button variant="plain" onClick={() => setQuery('')}>Show all books</Button></p>}
        </section>
      )}

      {books?.length === 0 && (
        <section className="books-empty">
          <h2>Nothing to read yet</h2>
          <p>Add a novel, a saved web page or any other Japanese text. In it you can look up words, hear a sentence and practice it, and see which words you know.</p>
          <p className="quiet">Old Japanese books are free at Aozora Bunko, as text files. Books from a shop only work when they have no copy protection.</p>
        </section>
      )}

      {pasting !== null && <PasteDialog text={pasting} onClose={() => useBooks.setState({ pasting: null })} />}
      {asking && <CheckDialog key={asking.source.id} asking={asking} />}
    </main>
  )
}
