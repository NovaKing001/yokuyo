import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Captions, Clapperboard, Settings } from 'lucide-react'
import { Button, IconButton, Progress } from '@/components/ui'
import { useLocal } from '@/lib/hooks'
import { useShortcuts } from '@/lib/shortcuts'
import { partOn } from '@shared/parts'
import { ShortcutsDialog } from '@/settings/Shortcuts'
import { toggleInList } from '@/playlist/AddToList'
import { levelKeys, markOpenWord, sendOpenWord } from '@/popup/PopupLayer'
import { stepKeys } from '@/popup/step'
import { setHost } from '@/popup/store'
import { jobText } from '@/library/Jobs'
import { useApp, type Route } from '@/store/app'
import { WordDialog } from '@/dictionary/WordDialog'
import { StudioController } from './controller'
import { StudioContext, useController, useStudio } from './context'
import { FocusButton, KeysButton, ModeSwitch, Timeline, Transport, ViewMenu, stepRate, stepVolume, toggleMute } from './Controls'
import { EmulateMenu } from './Emulate'
import { LineEditor } from './LineEditor'
import { Lyric } from './Lyric'
import { PitchStage } from './PitchStage'
import type { StageView } from './PitchStage'
import { KaraokeSummary, ResultPanel } from './ResultPanel'
import { SubtitlesDialog } from './Subtitles'
import { Transcript } from './Transcript'
import { isStill, letGo } from './WordPick'
import { toggleByEar } from './ByEar'

type From = Extract<Route, { name: 'studio' }>['from']

function MediaError() {
  const c = useController()
  const fail = useApp((s) => s.fail)
  const error = useStudio((s) => s.mediaError)
  const item = useStudio((s) => s.item)
  if (!item?.missing) return <p className="video-error" role="alert">{error}</p>
  return (
    <div className="video-error" role="alert">
      <p>{item.source.type === 'local' ? 'The file of this recording has moved or was deleted. Your lines and takes are still here.' : 'The downloaded file of this recording is gone. Paste its link in the library to download it again.'}</p>
      {item.source.type === 'local' && <Button onClick={() => void c.findAgain().catch(fail)}>Find it again</Button>}
    </div>
  )
}

function VideoPane() {
  const c = useController()
  const box = useRef<HTMLDivElement>(null)
  const error = useStudio((s) => s.mediaError)
  useEffect(() => {
    box.current!.prepend(c.media)
    return () => c.media.remove()
  }, [c])
  return (
    <div className="video-pane" ref={box} onClick={() => !error && c.togglePlay()}>
      {error && <MediaError />}
    </div>
  )
}

function StudioView({ from }: { from?: From }) {
  const c = useController()
  const go = useApp((s) => s.go)
  const item = useStudio((s) => s.item)
  const loadError = useStudio((s) => s.loadError)
  const mediaError = useStudio((s) => s.mediaError)
  const take = useStudio((s) => s.take)
  const phase = useStudio((s) => s.phase)
  const looking = useStudio((s) => s.looking)
  const hideText = useApp((s) => s.settings.hideText)
  const settings = useApp((s) => s.settings)
  const [focus, setFocus] = useLocal('yokuyo.focus', false)
  const [split, setSplit] = useLocal('yokuyo.split', 0.36)
  const [view, setView] = useLocal<StageView>('yokuyo.stageView', 'curve')
  const [sheet, setSheet] = useState<'subs' | 'edit' | 'split' | 'keys' | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const openLine = useCallback((how: 'edit' | 'split') => {
    const cue = c.s.cues[c.s.index]
    if (!cue) return
    c.cancel()
    c.reveal(cue.id)
    setSheet(how)
  }, [c])

  const settingsOpen = useApp((s) => !!s.settingsOver)
  useEffect(() => {
    if (!settingsOpen) return
    c.hold()
    return () => c.release()
  }, [c, settingsOpen])
  const openSettings = () => go({ name: 'settings', section: 'practice' })

  useEffect(() => setHost({ mediaId: c.mediaId, cue: (id) => c.s.cues.find((x) => x.id === id), card: (o) => c.card(o).catch(useApp.getState().fail) }), [c])
  const book = from && from !== 'asbplayer' ? from : item?.source.type === 'voice' && item.source.book && partOn(settings, 'books') ? { name: 'read' as const, id: item.source.book.id, place: item.source.book.place } : null
  useShortcuts('studio', {
    stop: () => {
      if (c.s.phase === 'loop') return c.stopLoop()
      if (c.s.pick && isStill(c.s.phase)) return letGo(c)
      // With nothing to stop, on to the page of the book that this sentence is from.
      if (book && isStill(c.s.phase) && c.media.paused && !c.s.hearing) return go(book)
      c.cancel()
    },
    play: () => c.togglePlay(), main: () => c.main(), next: () => void c.nextAndPractise(), loop: () => c.toggleLoop(),
    back: () => c.step(-1), forward: () => c.step(1), louder: () => stepVolume(1), quieter: () => stepVolume(-1), slower: () => stepRate(-1), faster: () => stepRate(1),
    original: () => void c.hear('original'), yours: () => void c.hear('yours'), corrected: () => void c.hear('corrected'), both: () => void c.hear('both'),
    mute: toggleMute, metronome: () => { const { settings: s, set } = useApp.getState(); void set({ metronome: !s.metronome }) },
    emulate: () => {
      const on = !c.emulating()
      c.setEmulating(on).then(() => useApp.getState().toast(on ? 'Emulating this voice: height, range and pace count too' : 'Only the melody counts now, whatever the height of your voice'), useApp.getState().fail)
    },
    byEar: toggleByEar, lookUp: () => c.lookUp(), addToList: () => toggleInList(c), graph: () => setView(view === 'words' ? 'curve' : 'words'),
    edit: () => openLine('edit'), split: () => openLine('split'), focus: () => setFocus(!focus), list: () => setSheet('keys'), settings: openSettings,
    ankiLine: () => { if (!sendOpenWord()) void c.card().catch(useApp.getState().fail) }, ankiCheck: () => { if (!sendOpenWord(true)) void c.card({ check: true }).catch(useApp.getState().fail) }, known: markOpenWord, ...levelKeys, ...stepKeys,
  })

  if (loadError) {
    return <main className="crash"><h1>This can’t be opened</h1><p>{loadError}</p><Button variant="solid" onClick={() => go({ name: 'library' })}>Go to the library</Button></main>
  }
  if (!item) return <main className="studio studio-loading" aria-busy="true" />
  const video = item.kind === 'video'
  const typed = item.source.type === 'voice'
  // The page this was opened from may be switched off.
  const page = from === 'asbplayer' ? from : typed && !(item.source.type === 'voice' && item.source.book) ? 'say' : 'library'
  const back = page !== 'library' && partOn(settings, page) ? page : 'library'
  const panel = phase === 'result' && take ? <ResultPanel take={take} /> : phase === 'summary' ? <KaraokeSummary /> : null
  const drag = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const r = body.current!.getBoundingClientRect()
    const move = (m: PointerEvent) => setSplit(Math.min(0.55, Math.max(0.18, (m.clientY - r.top) / r.height)))
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up) }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  return (
    <main className={`studio ${focus ? 'is-focus' : ''} studio-${item.kind}`}>
      <header className="studio-bar">
        <IconButton label={book ? 'Back to the book' : back === 'asbplayer' ? 'Back to asbplayer' : back === 'say' ? 'Back to your sentences' : 'Back to the library'} shortcut={book ? 'stop' : undefined} onClick={() => go(book ?? { name: back })}><ArrowLeft size={20} /></IconButton>
        {typed && hideText ? <h1>Your sentence</h1> : <h1 lang="ja" title={item.title}>{item.title}</h1>}
        {video && settings.watchMode && <Button variant="plain" onClick={() => go({ name: 'watch', mediaId: item.id, at: c.media.currentTime })}><Clapperboard size={18} aria-hidden />Watch</Button>}
        <EmulateMenu />
        <Button variant="plain" onClick={() => setSheet('subs')}><Captions size={18} aria-hidden />Subtitles</Button>
        <ViewMenu />
        <IconButton label="Settings" shortcut="settings" onClick={openSettings}><Settings size={19} /></IconButton>
        <KeysButton open={() => setSheet('keys')} />
        <FocusButton on={focus} toggle={() => setFocus(!focus)} />
      </header>
      <div className="studio-body" ref={body} style={{ '--split': focus ? '0fr' : `${split}fr`, '--rest': focus ? '1fr' : `${1 - split}fr` } as React.CSSProperties}>
        {!focus && (
          <div className="studio-top">
            {video && <VideoPane />}
            {!video && mediaError && <MediaError />}
            <Transcript lyrics={!video} />
          </div>
        )}
        {!focus && (
          <div className="splitter" role="separator" aria-orientation="horizontal" aria-label="Size of the stage" tabIndex={0} aria-valuemin={18} aria-valuemax={55} aria-valuenow={Math.round(split * 100)}
            onPointerDown={drag} onDoubleClick={() => setSplit(0.36)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') setSplit(Math.max(0.18, split - 0.03))
              if (e.key === 'ArrowDown') setSplit(Math.min(0.55, split + 0.03))
            }} />
        )}
        <section className={`studio-stage ${panel ? 'has-panel' : ''}`} aria-label="Stage">
          <div className="stage-head"><Lyric onEdit={() => openLine('edit')} onSplit={() => openLine('split')} /><ModeSwitch /></div>
          <PitchStage view={view} setView={setView} onSplit={() => openLine('split')} />
          {panel}
        </section>
      </div>
      <Timeline />
      <Transport />
      {looking && <WordDialog mediaId={item.id} {...looking} onClose={() => c.lookUp(false)} />}
      {sheet === 'subs' && <SubtitlesDialog onClose={() => setSheet(null)} />}
      {(sheet === 'edit' || sheet === 'split') && <LineEditor split={sheet === 'split'} onClose={() => setSheet(null)} />}
      {sheet === 'keys' && (
        <ShortcutsDialog screen="studio" onClose={() => setSheet(null)} />
      )}
    </main>
  )
}

/** Something on a server has to be here first, at least its sound. */
function SoundWait({ mediaId }: { mediaId: string }) {
  const { go, jobs } = useApp()
  const item = useApp((s) => s.items.find((i) => i.id === mediaId))
  const job = jobs.filter((j) => j.kind === 'jellyfin' && j.mediaId === mediaId).at(-1)
  const [error, setError] = useState<string | null>(null)
  const start = () => { setError(null); window.yokuyo.jellyfin.prepare(mediaId).catch((e: Error) => setError(e.message)) }
  useEffect(start, [mediaId]) // eslint-disable-line react-hooks/exhaustive-deps
  const wrong = error ?? (job?.stage === 'error' ? job.error : job?.stage === 'cancelled' ? 'This was stopped.' : null)
  return (
    <main className="sound-wait">
      <h1 lang="ja">{item?.title}</h1>
      {wrong ? <p role="alert">{wrong}</p> : <><p role="status">{job ? jobText(job) : 'Getting the sound from Jellyfin'}. Yokuyo needs it once, to hear the melody.</p><Progress value={job?.progress} label="Getting the sound" /></>}
      <div className="row">
        {wrong && <Button variant="solid" onClick={start}>Try again</Button>}
        <Button onClick={() => go({ name: 'library' })}>Back to the library</Button>
      </div>
    </main>
  )
}

export function Studio(props: { mediaId: string; at?: number; loop?: boolean; from?: From }) {
  const far = useApp((s) => s.items.find((i) => i.id === props.mediaId)?.watchOnly)
  return far ? <SoundWait mediaId={props.mediaId} /> : <OpenStudio {...props} />
}

function OpenStudio({ mediaId, at, loop, from }: { mediaId: string; at?: number; loop?: boolean; from?: From }) {
  const [c, setC] = useState<StudioController | null>(null)
  useEffect(() => {
    const next = new StudioController(mediaId, at)
    setC(next)
    void next.open()
    const stop = loop ? next.loopWhenReady() : undefined
    return () => { stop?.(); next.dispose() }
  }, [mediaId, at, loop])
  if (!c) return null
  return <StudioContext value={c}><StudioView from={from} /></StudioContext>
}
