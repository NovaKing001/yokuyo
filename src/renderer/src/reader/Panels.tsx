import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { Book, BookMark, BookPlace } from '@shared/books'
import { IconButton, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { headingAt, order, progressAt } from './text'

const percent = (v: number) => `${Math.floor(v * 100)}%`

export function ContentsPanel({ book, place, go, onMarks }: { book: Book; place: BookPlace; go: (p: BookPlace) => void; onMarks: (m: BookMark[]) => void }) {
  const [tab, setTab] = useState<'contents' | 'marks'>('contents')
  const here = headingAt(book, place)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => { void current.current?.scrollIntoView({ block: 'center' }) }, [tab])
  const marks = [...book.marks].sort((a, b) => order(a.place, b.place))
  return (
    <div className="rd-panel">
      <Segmented label="What to show" value={tab} options={[{ value: 'contents', label: 'Contents' }, { value: 'marks', label: 'Bookmarks' }]} onChange={setTab} />
      {tab === 'contents' ? (
        book.contents.length ? <ul className="menu" lang="ja">{book.contents.map((c, i) => (
          <li key={i}><button type="button" ref={i === here ? current : undefined} aria-current={i === here || undefined} style={{ paddingInlineStart: `${0.8 + (Math.min(c.level, 4) - 1) * 1.1}rem` }} onClick={() => go(c.place)}>{c.title}</button></li>
        ))}</ul> : <p className="quiet">This book has no table of contents.</p>
      ) : marks.length ? <ul className="menu">{marks.map((m) => (
        <li key={`${m.place.chapter}:${m.place.block}:${m.place.at}`} className="rd-mark">
          <button type="button" onClick={() => go(m.place)}><span lang="ja">{m.text || 'A page without text'}</span><small>{[book.contents[headingAt(book, m.place)]?.title, percent(progressAt(book, { ...m.place, block: 0, at: 0 }, undefined))].filter(Boolean).join(' · ')}</small></button>
          <IconButton label="Remove this bookmark" onClick={() => onMarks(book.marks.filter((x) => x !== m))}><X size={16} /></IconButton>
        </li>
      ))}</ul> : <p className="quiet">No bookmarks yet. The button with the ribbon adds one for the page you are on.</p>}
    </div>
  )
}

type Hit = Awaited<ReturnType<typeof window.yokuyo.books.search>>[number]
/** `found` stays with the reader, so that the list is still there for the next hit. */
export interface SearchState { text: string; hits: Hit[] | null }
export function SearchPanel({ book, found, onFound, go }: { book: Book; found: SearchState; onFound: (s: SearchState) => void; go: (h: Hit) => void }) {
  const [text, setText] = useState(found.text)
  const [hits, setHits] = useState(found.hits)
  const input = useRef<HTMLInputElement>(null)
  // After the panel, which takes the focus when it opens.
  useEffect(() => { const t = setTimeout(() => { input.current?.focus(); input.current?.select() }); return () => clearTimeout(t) }, [])
  useEffect(() => {
    const q = text.trim()
    if (q === found.text && found.hits) return
    if (!q) { setHits(null); return onFound({ text: '', hits: null }) }
    let live = true
    const t = setTimeout(() => window.yokuyo.books.search(book.id, q).then((h) => { if (live) { setHits(h); onFound({ text: q, hits: h }) } }, useApp.getState().fail), 250)
    return () => { live = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, book.id])
  return (
    <form className="rd-panel" role="search" onSubmit={(e) => { e.preventDefault(); if (hits?.length) go(hits[0]) }}>
      <label className="search"><span className="sr-only">Search in the book</span><Search size={16} aria-hidden /><input ref={input} type="search" lang="ja" value={text} placeholder="Search in the book" spellCheck={false} onChange={(e) => setText(e.target.value)} /></label>
      {hits && <p className="quiet" role="status">{hits.length >= 200 ? 'The first 200 places' : hits.length ? `${hits.length} ${hits.length === 1 ? 'place' : 'places'}` : 'Nothing found'}</p>}
      {!!hits?.length && <ul className="menu rd-hits" lang="ja">{hits.map((h, i) => <li key={i}><button type="button" onClick={() => go(h)}>{h.before}<mark>{h.hit}</mark>{h.after}</button></li>)}</ul>}
    </form>
  )
}
