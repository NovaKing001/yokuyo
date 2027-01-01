import { Component, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ErrorInfo, ReactNode } from 'react'
import { CircleAlert, CircleArrowUp, CircleCheck, CircleHelp, Info, X } from 'lucide-react'
import { Button, IconButton, TooltipLayer, useTopDialog } from './components/ui'
import { Logo } from './components/Logo'
import { Library } from './library/Library'
import { Studio } from './studio/Studio'
import { useJimaku, useJimakuAuto } from './jimaku/open'
import { CheckCard } from './anki/CheckCard'
import { useMiningSync } from './anki/mine'
import { useKnownSync } from './known/marks'
import { giveFiles } from './known/drop'
import { takeDrop, takePaste, usePictureSync } from './pictures/store'
import { HoverWord } from './popup/HoverWord'
import { PopupLayer } from './popup/PopupLayer'
import { SettingsOver, SettingsPage } from './settings/SettingsPage'
import { useReviewCount } from './review/due'
import { Onboarding } from './onboarding/Onboarding'
import { pageOn, PARTS, partOn, practicePages, type PracticePage } from '@shared/parts'
import type { Settings } from '@shared/types'
import { useApp } from './store/app'
import { engine, useAwake } from './lib/engine'
import { findYoutubeUrl } from './lib/youtube'
import { later } from './lib/lazy'
import { dialogOpen, isTyping } from './lib/hooks'
import { message, plural } from './lib/format'
import { listenToMouse } from './lib/mouse'
import { GitHubMenu } from './updates/github'
import { useUpdates, useUpdateSync } from './updates/store'

const MEDIA = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|wmv|flv|mpg|mpeg|ogv|3gp|vob|divx|mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|wma|aif|aiff|mka|ac3|ape|wv)$/i
const DICTIONARY = /\.(zip|json)$/i
const BOOK = /\.(epub|x?html?|xht|txt)$/i
const SUBS = /\.(srt|vtt|ass|ssa)$/i

// What can be switched off is only loaded when it is opened.
const ReviewPage = later(() => import('./review/ReviewPage'), 'ReviewPage')
const PlaylistPage = later(() => import('./playlist/PlaylistPage'), 'PlaylistPage')
const DictionaryPage = later(() => import('./dictionary/DictionaryPage'), 'DictionaryPage')
const SentencesPage = later(() => import('./sentences/SentencesPage'), 'SentencesPage')
const LessonsPage = later(() => import('./lessons/LessonsPage'), 'LessonsPage')
const SayPage = later(() => import('./say/SayPage'), 'SayPage')
const SpeakersPage = later(() => import('./speakers/SpeakersPage'), 'SpeakersPage')
const ProgressPage = later(() => import('./progress/ProgressPage'), 'ProgressPage')
const AsbplayerPage = later(() => import('./asbplayer/AsbplayerPage'), 'AsbplayerPage')
const JimakuDialog = later(() => import('./jimaku/JimakuDialog'), 'JimakuDialog')
const JellyfinPage = later(() => import('./jellyfin/JellyfinPage'), 'JellyfinPage')
const HelpPage = later(() => import('./help/HelpPage'), 'HelpPage')
const BooksPage = later(() => import('./books/BooksPage'), 'BooksPage')
const BookPage = later(() => import('./books/BookPage'), 'BookPage')
const UpdateDialog = later(() => import('./updates/UpdateDialog'), 'UpdateDialog')
const Reader = later(() => import('./reader/Reader'), 'Reader')
const Watch = later(() => import('./watch/Watch'), 'Watch')

class Boundary extends Component<{ children: ReactNode; reset: string }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) { return { error } }
  componentDidCatch(e: unknown, info: ErrorInfo) { console.error(e, info.componentStack) }
  componentDidUpdate(prev: { reset: string }) { if (prev.reset !== this.props.reset && this.state.error) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="crash">
        <h1>This screen stopped working</h1>
        <p>Your library and recordings are safe. Go back to the library, or try this screen again.</p>
        <div className="row">
          <Button variant="solid" onClick={() => { this.setState({ error: null }); useApp.getState().go({ name: 'library' }) }}>Go to the library</Button>
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
        </div>
        <details><summary>Details</summary><pre>{message(this.state.error)}</pre></details>
      </main>
    )
  }
}

/** The page of Practice seen last, until Yokuyo is closed. */
let lastPractice: PracticePage | undefined
const nameOf = (settings: Settings, page: PracticePage) => PARTS[page === 'lessons' && !partOn(settings, 'lessons') ? 'sounds' : page].name

function TopNav() {
  const route = useApp((s) => s.route)
  const go = useApp((s) => s.go)
  const settings = useApp((s) => s.settings)
  const due = useReviewCount(partOn(settings, 'review'))
  const running = useApp((s) => s.jobs.filter((j) => !['done', 'error', 'cancelled'].includes(j.stage)).length)
  const pages = practicePages(settings)
  const here = pages.find((p) => p === route.name)
  useEffect(() => { if (here) lastPractice = here }, [here])
  const dueCount = due > 0 && <span className="nav-count" aria-label={`${due} due today`}>{due}</span>
  const item = (name: 'library' | 'books' | 'dictionary' | 'progress') => pageOn(settings, name) && (
    <button type="button" aria-current={route.name === name || ((route.name === 'asbplayer' || route.name === 'jellyfin') && name === 'library') || (route.name === 'book' && name === 'books') ? 'page' : undefined} onClick={() => go({ name })}>
      {name === 'library' ? 'Library' : PARTS[name].name}
      {name === 'library' && running > 0 && <span className="nav-count" aria-label={`${running} running`}>{running}</span>}
    </button>
  )
  return (
    <>
      <header className="top-nav">
        <button type="button" className="brand" onClick={() => go({ name: 'library' })} aria-label="Yokuyo, library"><Logo /><span>Yokuyo</span></button>
        <nav aria-label="Main">
          {item('library')}
          {item('books')}
          {pages.length > 0 && <button type="button" aria-current={here ? 'page' : undefined} onClick={() => go({ name: pages.find((p) => p === lastPractice) ?? pages[0] })}>{pages.length > 1 ? 'Practice' : nameOf(settings, pages[0])}{dueCount}</button>}
          {item('dictionary')}
          {item('progress')}
          <span className="nav-gap" />
          <UpdateButton />
          {pageOn(settings, 'help') && <button type="button" className="nav-icon" aria-label="Help" data-tip="Help" aria-current={route.name === 'help' ? 'page' : undefined} onClick={() => go({ name: 'help' })}><CircleHelp size={20} aria-hidden /></button>}
          {partOn(settings, 'github') && <GitHubMenu />}
          <button type="button" aria-current={route.name === 'settings' ? 'page' : undefined} onClick={() => go({ name: 'settings' })}>Settings</button>
        </nav>
      </header>
      {here && pages.length > 1 && (
        <nav className="practice-nav" aria-label="Practice">
          {pages.map((p) => <button key={p} type="button" aria-current={p === here ? 'page' : undefined} onClick={() => go({ name: p })}>{nameOf(settings, p)}{p === 'review' && dueCount}</button>)}
        </nav>
      )}
    </>
  )
}

/** Only there when a newer version is, and nothing else speaks up about it. */
function UpdateButton() {
  const s = useUpdates((u) => u.status)
  const newest = s?.news[0]
  if (!newest || s.skipped) return null
  return <Button className="nav-update" tip={`Yokuyo ${newest.version} is here`} onClick={() => useUpdates.setState({ open: true })}><CircleArrowUp size={17} aria-hidden />{s.stage === 'ready' ? 'Restart' : 'Update'}</Button>
}

function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)
  const dialog = useTopDialog()
  const box = useRef<HTMLDivElement>(null)
  // The top layer keeps them in front of a dialog, whose edges would cut them off otherwise.
  useLayoutEffect(() => { if (dialog) box.current?.showPopover() }, [dialog])
  const list = (
    <div ref={box} className="toasts" role="status" popover={dialog ? 'manual' : undefined}>
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.tone === 'error' ? <CircleAlert size={18} aria-hidden /> : t.tone === 'good' ? <CircleCheck size={18} aria-hidden /> : <Info size={18} aria-hidden />}
          <span>{t.text}</span>
          {[t.action, t.also].map((a) => a && <Button key={a.label} variant="plain" onClick={() => { dismiss(t.id); a.run() }}>{a.label}</Button>)}
          <IconButton label="Dismiss" onClick={() => dismiss(t.id)}><X size={16} /></IconButton>
        </div>
      ))}
    </div>
  )
  return dialog ? createPortal(list, dialog) : list
}

/** Links and files are welcome anywhere on the window. */
function useDropAndPaste() {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const app = useApp.getState
    let depth = 0
    const wants = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].some((t) => t === 'Files' || t.startsWith('text/'))
    const enter = (e: DragEvent) => { if (wants(e)) { depth++; setOver(true) } }
    const leave = () => { if (depth > 0 && --depth === 0) setOver(false) }
    const move = (e: DragEvent) => { if (wants(e)) e.preventDefault() }
    const books = () => import('./books/store')
    /** On the page with the books, text is there to be read. */
    const takeText = (text: string) => {
      if (app().route.name !== 'books' || !text.trim() || (findYoutubeUrl(text) && !/\s/.test(text.trim()))) return false
      void books().then((b) => b.useBooks.setState({ pasting: text }))
      return true
    }
    const takeLink = (text: string) => {
      const url = findYoutubeUrl(text)
      if (!url) return false
      app().go({ name: 'library' })
      useApp.setState({ pendingLink: url })
      return true
    }
    const drop = async (e: DragEvent) => {
      depth = 0
      setOver(false)
      if (!e.dataTransfer || takeDrop(e)) return
      if (isTyping(e.target) && !e.dataTransfer.files.length) return
      e.preventDefault()
      const files = [...e.dataTransfer.files]
      if (!files.length) {
        const plain = e.dataTransfer.getData('text/plain')
        if (!takeText(plain) && !takeLink(e.dataTransfer.getData('text/uri-list') || plain)) app().toast('That is not a YouTube link. Drop a link, or video, audio and subtitle files.', 'info')
        return
      }
      try {
        const paths = files.map((f) => window.yokuyo.pathForFile(f)).filter(Boolean)
        if (giveFiles(paths)) return
        const texts = partOn(app().settings, 'books') ? paths.filter((p) => BOOK.test(p)) : []
        if (texts.length) {
          void books().then((b) => b.addBooks(texts))
          if (texts.length === paths.length) return
        }
        const media = paths.filter((p) => MEDIA.test(p))
        const subs = paths.filter((p) => SUBS.test(p))
        const route = app().route
        const zips = paths.filter((p) => DICTIONARY.test(p))
        if (zips.length && !media.length && !subs.length) {
          if (route.name !== 'studio' && route.name !== 'watch' && route.name !== 'dictionary') app().go({ name: 'settings', section: 'dictionaries' })
          return void (await app().addDictionaries(zips))
        }
        if (subs.length && !media.length && (route.name === 'studio' || route.name === 'watch')) {
          app().putItem(await window.yokuyo.subtitles.addFiles(route.mediaId, subs))
          app().toast(`Added ${plural(subs.length, 'subtitle file')}`, 'good')
          return
        }
        if (!media.length) {
          if (texts.length) return
          app().toast(subs.length ? 'To add subtitles, open the video first and drop the file there.' : 'Yokuyo can’t open that kind of file. Try a video or audio file, ' + (partOn(app().settings, 'books') ? 'a book (EPUB, HTML or text), ' : '') + 'or a dictionary for Yomitan (.zip, or .json for a whole collection).', 'info')
          return
        }
        await window.yokuyo.library.importLocal(media)
        app().toast(`Adding ${plural(media.length, 'file')} to your library`)
      } catch (err) { app().fail(err) }
    }
    const paste = (e: ClipboardEvent) => {
      if (takePaste(e) || isTyping(e.target) || dialogOpen()) return
      const text = e.clipboardData?.getData('text') ?? ''
      const files = partOn(app().settings, 'books') ? [...(e.clipboardData?.files ?? [])].map((f) => window.yokuyo.pathForFile(f)).filter((p) => BOOK.test(p)) : []
      if (files.length) return void books().then((b) => b.addBooks(files))
      if (text.trim() && !takeText(text) && !takeLink(text)) app().toast('The clipboard has no YouTube link.', 'info')
    }
    addEventListener('dragenter', enter)
    addEventListener('dragleave', leave)
    addEventListener('dragover', move)
    addEventListener('drop', drop)
    addEventListener('paste', paste)
    return () => {
      removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', move)
      removeEventListener('drop', drop); removeEventListener('paste', paste)
    }
  }, [])
  return over
}

export function App() {
  const route = useApp((s) => s.route)
  const onboarding = useApp((s) => s.onboarding)
  const popup = useApp((s) => s.settings.popupDictionary)
  const hoverWord = useApp((s) => s.settings.hoverWord)
  const settingsOver = useApp((s) => s.settingsOver)
  const over = useDropAndPaste()
  const books = useApp((s) => partOn(s.settings, 'books'))
  const freeMemory = useApp((s) => s.settings.freeMemory)
  useEffect(() => engine.rest(freeMemory), [freeMemory])
  useAwake(route.name === 'studio' || route.name === 'watch')
  useKnownSync()
  usePictureSync()
  useEffect(listenToMouse, [])
  useMiningSync()
  useJimakuAuto()
  useUpdateSync()
  const updates = useUpdates((s) => s.open)
  const jimaku = useJimaku((s) => s.mediaId)
  return (
    <div className={`app route-${route.name}`}>
      {onboarding ? <Boundary reset="onboarding"><Onboarding /></Boundary> : (
        <>
          {route.name !== 'studio' && route.name !== 'watch' && route.name !== 'read' && <TopNav />}
          <Boundary reset={route.name}><Suspense fallback={null}>
            {route.name === 'library' && <Library />}
            {route.name === 'books' && <BooksPage />}
            {route.name === 'book' && <BookPage key={route.id} id={route.id} />}
            {route.name === 'read' && <Reader key={route.id} id={route.id} place={route.place} />}
            {route.name === 'review' && <ReviewPage />}
            {route.name === 'playlist' && <PlaylistPage />}
            {route.name === 'dictionary' && <DictionaryPage word={route.word} />}
            {route.name === 'sentences' && <SentencesPage word={route.word} back={route.back} />}
            {route.name === 'lessons' && <LessonsPage />}
            {route.name === 'say' && <SayPage />}
            {route.name === 'asbplayer' && <AsbplayerPage />}
            {route.name === 'speakers' && <SpeakersPage />}
            {route.name === 'progress' && <ProgressPage />}
            {route.name === 'help' && <HelpPage page={route.page} at={route.at} back={route.back} />}
            {route.name === 'settings' && <SettingsPage section={route.section} request={route} />}
            {route.name === 'studio' && <Studio key={route.mediaId} mediaId={route.mediaId} at={route.at} loop={route.loop} from={route.from} />}
            {route.name === 'watch' && <Watch key={route.mediaId} mediaId={route.mediaId} at={route.at} />}
            {route.name === 'jellyfin' && <JellyfinPage path={route.path} />}
          </Suspense></Boundary>
        </>
      )}
      {over && <div className="drop-veil" aria-hidden><p>Drop it here<small>{route.name === 'studio' || route.name === 'watch' ? 'Subtitles go to this video. Other files and links go to your library.' : books ? 'A YouTube link, video and audio files, or books and texts.' : 'A YouTube link, or video and audio files.'}</small></p></div>}
      {popup && !onboarding && <PopupLayer />}
      {hoverWord && !onboarding && <HoverWord />}
      {settingsOver && <SettingsOver section={settingsOver.section} request={settingsOver} />}
      {jimaku && <Suspense fallback={null}><JimakuDialog key={jimaku} mediaId={jimaku} /></Suspense>}
      {updates && <Suspense fallback={null}><UpdateDialog /></Suspense>}
      <CheckCard />
      <Toasts />
      <TooltipLayer />
    </div>
  )
}
