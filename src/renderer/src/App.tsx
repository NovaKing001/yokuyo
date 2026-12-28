import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ErrorInfo, ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { Button, IconButton, TooltipLayer, useTopDialog } from './components/ui'
import { Logo } from './components/Logo'
import { Library } from './library/Library'
import { Studio } from './studio/Studio'
import { ProgressPage } from './progress/ProgressPage'
import { SettingsPage } from './settings/SettingsPage'
import { DictionaryPage } from './dictionary/DictionaryPage'
import { LessonsPage } from './lessons/LessonsPage'
import { SpeakersPage } from './speakers/SpeakersPage'
import { SayPage } from './say/SayPage'
import { ReviewPage } from './review/ReviewPage'
import { useReviewCount } from './review/due'
import { Onboarding } from './onboarding/Onboarding'
import { useApp } from './store/app'
import { findYoutubeUrl } from './lib/youtube'
import { dialogOpen, isTyping } from './lib/hooks'
import { message, plural } from './lib/format'

const MEDIA = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|wmv|flv|mpg|mpeg|ogv|3gp|vob|divx|mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|wma|aif|aiff|mka|ac3|ape|wv)$/i
const DICTIONARY = /\.zip$/i
const SUBS = /\.(srt|vtt|ass|ssa)$/i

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

function TopNav() {
  const route = useApp((s) => s.route)
  const go = useApp((s) => s.go)
  const due = useReviewCount()
  const running = useApp((s) => s.jobs.filter((j) => !['done', 'error', 'cancelled'].includes(j.stage)).length)
  return (
    <header className="top-nav">
      <button type="button" className="brand" onClick={() => go({ name: 'library' })} aria-label="Yokuyo, library"><Logo /><span>Yokuyo</span></button>
      <nav aria-label="Main">
        {(['library', 'review', 'dictionary', 'lessons', 'say', 'speakers', 'progress', 'settings'] as const).map((name) => (
          <button key={name} type="button" aria-current={route.name === name ? 'page' : undefined} onClick={() => go({ name })}>
            {{ library: 'Library', review: 'Review', dictionary: 'Dictionary', lessons: 'Lessons', say: 'Say anything', speakers: 'Speakers', progress: 'Progress', settings: 'Settings' }[name]}
            {name === 'review' && due > 0 && <span className="nav-count" aria-label={`${due} due today`}>{due}</span>}
            {name === 'library' && running > 0 && <span className="nav-count" aria-label={`${running} running`}>{running}</span>}
          </button>
        ))}
      </nav>
    </header>
  )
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
          {t.action && <Button variant="plain" onClick={() => { t.action!.run(); dismiss(t.id) }}>{t.action.label}</Button>}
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
      if (!e.dataTransfer) return
      if (isTyping(e.target) && !e.dataTransfer.files.length) return
      e.preventDefault()
      const files = [...e.dataTransfer.files]
      if (!files.length) {
        if (!takeLink(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'))) app().toast('That is not a YouTube link. Drop a link, or video, audio and subtitle files.', 'info')
        return
      }
      try {
        const paths = files.map((f) => window.yokuyo.pathForFile(f)).filter(Boolean)
        const media = paths.filter((p) => MEDIA.test(p))
        const subs = paths.filter((p) => SUBS.test(p))
        const route = app().route
        const zips = paths.filter((p) => DICTIONARY.test(p))
        if (zips.length && !media.length && !subs.length) {
          if (route.name !== 'studio' && route.name !== 'dictionary') app().go({ name: 'settings', section: 'dictionaries' })
          return void (await app().addDictionaries(zips))
        }
        if (subs.length && !media.length && route.name === 'studio') {
          app().putItem(await window.yokuyo.subtitles.addFiles(route.mediaId, subs))
          app().toast(`Added ${plural(subs.length, 'subtitle file')}`, 'good')
          return
        }
        if (!media.length) {
          app().toast(subs.length ? 'To add subtitles, open the video first and drop the file there.' : 'Yokuyo can’t open that kind of file. Try a video or audio file, or a dictionary for Yomitan (.zip).', 'info')
          return
        }
        await window.yokuyo.library.importLocal(media)
        app().toast(`Adding ${plural(media.length, 'file')} to your library`)
      } catch (err) { app().fail(err) }
    }
    const paste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || dialogOpen()) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (text.trim() && !takeLink(text)) app().toast('The clipboard has no YouTube link.', 'info')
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
  const over = useDropAndPaste()
  return (
    <div className={`app route-${route.name}`}>
      {onboarding ? <Boundary reset="onboarding"><Onboarding /></Boundary> : (
        <>
          {route.name !== 'studio' && <TopNav />}
          <Boundary reset={route.name}>
            {route.name === 'library' && <Library />}
            {route.name === 'review' && <ReviewPage />}
            {route.name === 'dictionary' && <DictionaryPage />}
            {route.name === 'lessons' && <LessonsPage />}
            {route.name === 'say' && <SayPage />}
            {route.name === 'speakers' && <SpeakersPage />}
            {route.name === 'progress' && <ProgressPage />}
            {route.name === 'settings' && <SettingsPage section={route.section} />}
            {route.name === 'studio' && <Studio key={route.mediaId} mediaId={route.mediaId} at={route.at} />}
          </Boundary>
        </>
      )}
      {over && <div className="drop-veil" aria-hidden><p>Drop it here<small>{route.name === 'studio' ? 'Subtitles go to this video. Other files and links go to your library.' : 'A YouTube link, or video and audio files.'}</small></p></div>}
      <Toasts />
      <TooltipLayer />
    </div>
  )
}
