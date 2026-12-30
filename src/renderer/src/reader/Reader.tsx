import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ALargeSmall, ArrowLeft, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Focus, Keyboard, List, Maximize, Minimize, Palette, Search, Undo2 } from 'lucide-react'
import type { Book, BookFurigana, BookPatch, BookPlace } from '@shared/books'
import type { KnownLevel, LineText } from '@shared/types'
import { currentSentence, markOpenWordAs, sendSentence, useBookHost } from '@/books/host'
import { MarkRest, undoMarks } from '@/books/MarkRest'
import { hearSentence, practiceSentence, stopHearing, type Said } from '@/books/speak'
import { useBook, useBooksSync } from '@/books/store'
import { Button, Dialog, IconButton, Popover, Switch } from '@/components/ui'
import { overrideTheme } from '@/lib/theme'
import { useFullscreen } from '@/lib/fullscreen'
import { useSize } from '@/lib/hooks'
import { useShortcutName, useShortcuts } from '@/lib/shortcuts'
import { onThemeChange } from '@/lib/theme'
import { markOpenWord, sendOpenWord, switchFurigana } from '@/popup/PopupLayer'
import { stepKeys } from '@/popup/step'
import { usePopup } from '@/popup/store'
import { BookLook, COUNT_OF } from '@/settings/Books'
import { ShortcutsDialog } from '@/settings/Shortcuts'
import { ThemePicker } from '@/settings/Themes'
import { useApp } from '@/store/app'
import { bookImage } from '@shared/books'
import type { Picture } from './Block'
import { Chapters } from './chapters'
import { charsOf } from './measure'
import { Counted } from './Counted'
import { dressOf, scopedCss } from './dress'
import { Pages } from './Pages'
import { ContentsPanel, SearchPanel, type SearchState } from './Panels'
import { Scroll } from './Scroll'
import { firstSentence, headingAt, order, progressAt, progressIn, sentenceOf, shapeOf, textsBetween } from './text'
import { realPlace, type Spot, type View } from './view'

const FURIGANA_KEY = 'yokuyo.bookFurigana'
/** Furigana away, and back to what it was before. */
function toggleFurigana() {
  const { settings: { bookFurigana: now }, set } = useApp.getState()
  if (now !== 'none') localStorage.setItem(FURIGANA_KEY, now)
  const before = localStorage.getItem(FURIGANA_KEY) as BookFurigana | null
  void set({ bookFurigana: now !== 'none' ? 'none' : before && ['printed', 'all', 'unknown', 'point'].includes(before) ? before : 'printed' })
}

/** Writes the place down, but not at every page of somebody who leafs through the book. */
function useSaving(id: string) {
  const fail = useApp((s) => s.fail)
  const waits = useRef<BookPatch | null>(null)
  const timer = useRef(0)
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = 0
    const patch = waits.current
    waits.current = null
    if (patch) window.yokuyo.books.update(id, patch).catch(fail)
  }, [id, fail])
  useEffect(() => {
    addEventListener('pagehide', flush)
    return () => { removeEventListener('pagehide', flush); flush() }
  }, [flush])
  return useCallback((patch: BookPatch) => { waits.current = { ...waits.current, ...patch }; if (!timer.current) timer.current = window.setTimeout(flush, 1000) }, [flush])
}

/** Whether the theme is a dark one, for characters that a book has as black pictures. */
function useDark(): boolean {
  const look = () => getComputedStyle(document.documentElement).colorScheme.includes('dark')
  const [dark, setDark] = useState(look)
  useEffect(() => onThemeChange(() => setDark(look())), [])
  return dark
}

/** The bar is there while the pointer is at the top edge. */
function useNear(): [boolean, (e: React.PointerEvent) => void, () => void] {
  // At first it shows where everything is.
  const [near, setNear] = useState(true)
  const timer = useRef(0)
  const later = useCallback((ms: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => { timer.current = 0; setNear(false) }, ms) }, [])
  useEffect(() => { later(2500); return () => clearTimeout(timer.current) }, [later])
  const move = (e: React.PointerEvent) => {
    if (e.clientY < (near ? 72 : 20)) { clearTimeout(timer.current); timer.current = 0; if (!near) setNear(true) } else if (near && !timer.current) later(400)
  }
  return [near, move, () => { if (near && !timer.current) later(400) }]
}

function Opened({ book, place }: { book: Book; place?: BookPlace }) {
  const { settings: s, set, go, fail, toast } = useApp()
  const { id } = book
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const chapters = useMemo(() => new Chapters(id, book.chars.length), [id])
  const lines = useMemo(() => { void id; return new Map<string, LineText>() }, [id])
  const [start] = useState(() => realPlace(book, place ?? (book.finished && book.progress >= 1 ? undefined : book.place)))
  const main = useRef<HTMLElement>(null)
  const view = useRef<View>(null)
  const [box, size] = useSize<HTMLDivElement>()
  const [spot, setSpot] = useState<Spot | null>(null)
  const [way, setWay] = useState<{ place: BookPlace; turns: number } | null>(null)
  const [picture, setPicture] = useState<Picture | null>(null)
  const [keys, setKeys] = useState(false)
  const [rest, setRest] = useState<string[] | null>(null)
  const [found, setFound] = useState<SearchState>({ text: '', hits: null })
  const hit = useRef<{ place: BookPlace; length: number } | null>(null)
  const [near, pointed, left] = useNear()
  const [full, toggleFull] = useFullscreen()
  const dark = useDark()
  const save = useSaving(id)

  useEffect(() => { window.yokuyo.books.update(id, { openedAt: Date.now() }).catch(fail); return () => { stopHearing(); usePopup.getState().close(); CSS.highlights.delete('book-hit') } }, [id, fail])

  const here = useRef<Spot | null>(null)
  const onSpot = useCallback((next: Spot) => {
    const now = here.current
    const same = (a: BookPlace | null, b: BookPlace | null) => a === b || (!!a && !!b && !order(a, b))
    if (!now || now.last !== next.last || !same(now.from, next.from) || !same(now.to, next.to) || !same(now.at, next.at)) {
      here.current = next
      setSpot(next)
      const progress = next.last ? 1 : Math.min(0.999, progressAt(book, next.from, chapters.peek(next.from.chapter)))
      save({ place: next.at, progress, ...(next.last ? { finished: true } : {}) })
    }
    const h = hit.current
    if (!h) return
    // What was searched for lights up for a moment.
    const el = main.current?.querySelector(`[data-scan-cue="${h.place.chapter}:${h.place.block}"]`)
    if (!el) return
    CSS.highlights.set('book-hit', new Highlight(...charsOf(el).ranges(h.place.at, h.place.at + h.length)))
    // The words may be drawn again meanwhile, so this is done again until the time is over.
    setTimeout(() => { if (hit.current === h) { hit.current = null; CSS.highlights.delete('book-hit') } }, 2500)
  }, [book, chapters, save])

  const jump = useCallback((to: BookPlace) => {
    const now = here.current
    usePopup.getState().close()
    if (now) setWay({ place: now.at, turns: 0 })
    // The panel gives the focus back to its button, which would keep the bar on top of the text.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    view.current?.go(to)
  }, [])
  // Somebody may ask for another place while the book is open.
  const asked = useRef(place)
  useEffect(() => { if (place && place !== asked.current) view.current?.go(place); asked.current = place }, [place])
  const turn = (step: 1 | -1) => {
    view.current?.turn(step)
    // Whoever reads on here has no need to go back.
    setWay((w) => (w && w.turns < 7 ? { ...w, turns: w.turns + 1 } : null))
  }
  const act = useMemo(() => ({ follow: jump, enlarge: setPicture }), [jump])

  // The same object while the book is open: a new one closes the pop-up, and the book changes with every page that is saved.
  const first = useRef(book)
  first.current = book
  const page = useMemo(() => ({ book: first.current, sentenceAt: (chapter: number, block: number, at: number) => sentenceOf(chapters.peek(chapter), { chapter, block, at }) }), [chapters])
  useBookHost(page)
  const sentence = (): Said | null => currentSentence() ?? (here.current && firstSentence(chapters.peek(here.current.from.chapter), here.current.from, here.current.to))
  const withSentence = (f: (b: Book, x: Said) => Promise<void>) => () => { const x = sentence(); if (x) f(book, x).catch(fail) }

  const marked = spot ? book.marks.filter((m) => order(m.place, spot.from) >= 0 && (spot.to ? order(m.place, spot.to) < 0 : m.place.chapter === spot.from.chapter)) : []
  const setMarks = (marks: Book['marks']) => void window.yokuyo.books.update(id, { marks }).catch(fail)
  const mark = () => {
    if (!spot) return
    if (marked.length) return setMarks(book.marks.filter((m) => !marked.includes(m)))
    const text = textsBetween(chapters.peek(spot.from.chapter), spot.from, spot.to, () => null).join(' ').trim().slice(0, 40)
    setMarks([...book.marks, { place: spot.from, text, at: Date.now() }])
  }
  const seen = (): string[] => {
    const now = here.current
    if (!now) return []
    const { from, to } = now
    const out: string[] = []
    // A window that scrolls may show the end of one chapter and the start of another.
    for (let c = from.chapter; c <= (to?.chapter ?? from.chapter); c++) out.push(...textsBetween(chapters.peek(c), c === from.chapter ? from : { chapter: c, block: 0, at: 0 }, to, (block) => lines.get(`${c}:${block}`)))
    return out
  }
  const statuses = s.bookStatuses && s.knownWords
  /** Focused mode: the text without the marks of the words. Looking up and marking words works as always. */
  const focus = () => void set(statuses ? { bookStatuses: false } : { bookStatuses: true, knownWords: true })
  const press = (shortcut: string) => () => main.current?.querySelector<HTMLElement>(`.rd-bar [data-shortcut="${shortcut}"]`)?.click()
  const vertical = s.bookDirection === 'vertical'
  const close = () => go({ name: 'book', id })
  const level = (l: KnownLevel) => () => markOpenWordAs(l)
  const card = (check?: boolean) => {
    if (sendOpenWord(check)) return
    const x = currentSentence()
    if (x) void sendSentence(x, check)
    else toast('Open a word or point at a sentence first: the card is made for that.')
  }
  useShortcuts('read', {
    pageLeft: () => turn(vertical ? 1 : -1), pageRight: () => turn(vertical ? -1 : 1), pageNext: () => turn(1), pageBefore: () => turn(-1),
    hearSentence: withSentence(hearSentence), practiceSentence: withSentence(practiceSentence),
    furigana: toggleFurigana, statuses: focus,
    bookmark: mark, contents: press('contents'), findInBook: press('findInBook'),
    markRest: () => setRest(seen()), undoMarks: () => void undoMarks().then((done) => { if (!done) toast('There are no marks to undo.') }, fail),
    known: markOpenWord, ...stepKeys, wordFurigana: switchFurigana, ankiCard: () => card(), ankiCheck: () => card(true),
    level0: level(0), level1: level(1), level2: level(2), level3: level(3), level4: level(4), level5: level(5), levelIgnored: level(-1),
    stop: () => { if (full) toggleFull(); else close() }, fullScreen: toggleFull, list: () => setKeys(true), settings: () => go({ name: 'settings', section: 'books' }),
  })

  const wheel = useRef({ sum: 0, at: 0 })
  const onWheel = (e: React.WheelEvent) => {
    if (s.bookFlow !== 'pages' || e.ctrlKey || (e.target as Element).closest('.rd-bar, .popover, dialog')) return
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY)
    const delta = (sideways ? (vertical ? -e.deltaX : e.deltaX) : e.deltaY) * (e.deltaMode ? 40 : 1)
    const w = wheel.current
    const since = e.timeStamp - w.at
    w.at = e.timeStamp
    // A notch of a wheel is one large step; a touchpad sends many small ones, and goes on sending them for a while.
    if (Math.abs(delta) >= 50) { w.sum = 0; if (since > 40) turn(delta > 0 ? 1 : -1); return }
    if (since > 200 || Math.sign(delta) !== Math.sign(w.sum)) w.sum = 0
    const before = Math.trunc(w.sum / 160)
    w.sum += delta
    if (Math.trunc(w.sum / 160) !== before) turn(delta > 0 ? 1 : -1)
  }

  const { bookDirection, bookSize, bookSpacing, bookMargin, bookLetters, bookLine } = s
  const { bookFont, bookFontName, bookBold, bookRuby, bookParaSpace, bookIndent, bookCss, bookPage, bookWhole, bookTheme } = s
  const dress = useMemo(() => dressOf({ bookFont, bookFontName, bookBold, bookLetters, bookRuby, bookParaSpace, bookIndent, bookCss }), [bookFont, bookFontName, bookBold, bookLetters, bookRuby, bookParaSpace, bookIndent, bookCss])
  const css = useMemo(() => scopedCss(bookCss), [bookCss])
  const many = bookPage === 'full' ? 0 : s[COUNT_OF[bookPage]]
  const count = useMemo(() => (bookPage === 'full' ? null : { unit: bookPage, count: many, whole: bookWhole }), [bookPage, many, bookWhole])
  useEffect(() => { if (bookTheme) { overrideTheme(bookTheme); return () => overrideTheme(null) } }, [bookTheme])
  const lastSize = useRef(size)
  // Hidden for a moment, the page has no size. It stays as it was.
  if (size.width > 100 && size.height > 100) lastSize.current = size
  const { width, height } = lastSize.current
  const shape = useMemo(() => (width > 100 ? shapeOf(width, height, { bookDirection, bookSize, bookSpacing, bookMargin, bookLetters, bookLine }) : null), [width, height, bookDirection, bookSize, bookSpacing, bookMargin, bookLetters, bookLine])
  const heading = spot && book.contents[headingAt(book, spot.from)]?.title
  const settingsKey = useShortcutName('settings')
  const at = spot ? (spot.last ? 100 : s.bookFoot === 'chapter' ? Math.floor(progressIn(book, spot.from, chapters.peek(spot.from.chapter)) * 100) : Math.floor(progressAt(book, spot.from, chapters.peek(spot.from.chapter)) * 100)) : null
  const text = useMemo(() => {
    if (!shape) return null
    const all = { ref: view, book: first.current, chapters, shape, dress, fade: s.bookFade, furigana: s.bookFurigana, start: here.current?.at ?? start, act, onSpot, lines }
    return s.bookFlow === 'scroll' ? <Scroll {...all} /> : count ? <Counted {...all} count={count} /> : <Pages {...all} />
  }, [s.bookFlow, count, shape, dress, s.bookFade, chapters, s.bookFurigana, start, act, onSpot, lines])
  return (
    <main ref={main} className={`rd ${vertical ? 'is-vertical' : ''} ${dark ? 'is-dark' : ''}`} onPointerMove={pointed} onPointerLeave={left} onWheel={onWheel}>
      <header className={`studio-bar rd-bar ${near ? 'is-near' : ''}`}>
        <IconButton label="Back to the book" onClick={close}><ArrowLeft size={20} /></IconButton>
        <h1 lang="ja" title={book.title}>{book.title}{heading && <span className="quiet">{heading}</span>}</h1>
        <Popover letGo label="Contents and bookmarks" shortcut="contents" button={<List size={19} aria-hidden />} className="icon-btn" align="end">
          {(shut) => <ContentsPanel book={book} place={spot?.from ?? start} go={(p) => { shut(); jump(p) }} onMarks={setMarks} />}
        </Popover>
        <IconButton label={marked.length ? 'Take the bookmark away' : 'Bookmark this page'} shortcut="bookmark" pressed={marked.length > 0} onClick={mark}>{marked.length ? <BookmarkCheck size={19} /> : <Bookmark size={19} />}</IconButton>
        <Popover letGo label="Search in the book" shortcut="findInBook" button={<Search size={19} aria-hidden />} className="icon-btn" align="end">
          {(shut) => <SearchPanel book={book} found={found} onFound={setFound} go={(h) => { shut(); hit.current = { place: h.place, length: h.hit.length }; jump(h.place) }} />}
        </Popover>
        <IconButton label={statuses ? 'Focused mode: hide the word statuses' : 'Focused mode is on: show the word statuses'} shortcut="statuses" pressed={!statuses} onClick={focus}><Focus size={19} /></IconButton>
        <Popover letGo label="Text and furigana" button={<ALargeSmall size={21} aria-hidden />} className="icon-btn" align="end">
          {() => <div className="menu-form rd-look"><BookLook furigana /><Button onClick={() => go({ name: 'settings', section: 'books' })}>Font, colors, CSS and more{settingsKey && <kbd>{settingsKey}</kbd>}</Button></div>}
        </Popover>
        <Popover letGo label="Theme" button={<Palette size={19} aria-hidden />} className="icon-btn" align="end">{() => <div className="menu-form rd-themes"><Switch label="Another theme for books" checked={!!bookTheme} onChange={(on) => set({ bookTheme: on ? s.theme : '' })} />{bookTheme ? <ThemePicker value={bookTheme} onChange={(t) => set({ bookTheme: t })} /> : <ThemePicker />}</div>}</Popover>
        <IconButton label={full ? 'Leave the full screen' : 'Full screen'} shortcut="fullScreen" onClick={toggleFull}>{full ? <Minimize size={19} /> : <Maximize size={19} />}</IconButton>
        <IconButton label="Keyboard shortcuts" shortcut="list" onClick={() => setKeys(true)}><Keyboard size={19} /></IconButton>
      </header>
      {css && <style>{css}</style>}
      <div className="rd-room" ref={box}>
        {text}
        {s.bookFlow === 'pages' && shape && (['left', 'right'] as const).map((side) => {
          const step = (side === 'left') === vertical ? 1 : -1
          return <button key={side} type="button" tabIndex={-1} className={`rd-turn is-${side}`} style={{ width: shape.left - shape.size * 0.8 }} aria-label={step > 0 ? 'Next page' : 'Previous page'} disabled={step > 0 && spot?.last} onPointerDown={(e) => e.preventDefault()} onClick={() => turn(step)}>{side === 'left' ? <ChevronLeft size={26} aria-hidden /> : <ChevronRight size={26} aria-hidden />}</button>
        })}
      </div>
      <footer className="rd-foot">
        {at !== null && s.bookFoot !== 'none' && <span>{at}%{s.bookFoot === 'chapter' && ' of the chapter'}</span>}
        {way && <Button variant="plain" onClick={() => { view.current?.go(way.place); setWay(null) }}><Undo2 size={16} aria-hidden />Back to where you were</Button>}
      </footer>
      {rest && <MarkRest texts={rest} onClose={() => setRest(null)} />}
      {keys && <ShortcutsDialog screen="read" onClose={() => setKeys(false)} />}
      {picture && <Dialog title={picture.alt || 'Picture'} className="rd-large" onClose={() => setPicture(null)}><img src={bookImage(id, picture.image)} alt={picture.alt} /></Dialog>}
    </main>
  )
}

export function Reader({ id, place }: { id: string; /** instead of where it was left */ place?: BookPlace }) {
  useBooksSync()
  const book = useBook(id)
  const go = useApp((s) => s.go)
  if (book === undefined) return <main className="rd" aria-busy="true" />
  if (!book || !book.chars.length) {
    return (
      <main className="crash">
        <h1>{book ? 'There is nothing to read in this book' : 'This book isn’t here anymore'}</h1>
        <p>{book ? 'Remove it and add the file again.' : 'It may have been removed. Your other books are on the Books page.'}</p>
        <Button variant="solid" onClick={() => go({ name: 'books' })}>Go to your books</Button>
      </main>
    )
  }
  return <Opened book={book} place={place} />
}
