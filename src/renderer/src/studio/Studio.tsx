import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Captions } from 'lucide-react'
import { Button, Dialog, IconButton } from '@/components/ui'
import { dialogOpen, isTyping, useLocal } from '@/lib/hooks'
import { useApp } from '@/store/app'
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

const KEYS: [string, string][] = [
  ['Space', 'Play or pause'], ['R', 'Practice or loop, stop, or try again'], ['←  →', 'Previous or next line'], ['N', 'Practice the next line'],
  ['A', 'Hear the original'], ['S', 'Hear yours'], ['C', 'Hear yours with the pitch corrected'], ['D', 'Hear both, back to back'],
  ['L', 'Loop this line or the picked words'], ['[  ]', 'Slower or faster'], ['↑  ↓', 'Original louder or quieter'], ['M', 'Mute the original'], ['T', 'Metronome on or off'], ['V', 'Emulate this voice, or the melody only'],
  ['H', 'Practice by ear: hide or show the text'], ['W', 'Look up the picked words in the dictionary'], ['G', 'Curve, or word by word'], ['E', 'Edit this line'], ['X', 'Split this line, or split off the picked words'], ['F', 'Only the stage'], ['Esc', 'Stop, or let go of the picked words'], ['?', 'This list'],
]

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

function StudioView() {
  const c = useController()
  const go = useApp((s) => s.go)
  const item = useStudio((s) => s.item)
  const loadError = useStudio((s) => s.loadError)
  const mediaError = useStudio((s) => s.mediaError)
  const take = useStudio((s) => s.take)
  const phase = useStudio((s) => s.phase)
  const looking = useStudio((s) => s.looking)
  const hideText = useApp((s) => s.settings.hideText)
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

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target) || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') return void (c.s.phase === 'loop' ? c.stopLoop() : c.s.pick && isStill(c.s.phase) ? letGo(c) : c.cancel())
      // Let a focused button or option do its own thing with Space and arrows.
      const el = e.target as HTMLElement
      if (e.key === ' ' && el.matches?.('button, summary, input') && el.matches(':focus-visible')) return
      if (e.key.startsWith('Arrow') && el.matches?.('input[type=radio], input[type=range]:not(.timeline input), [role=separator]')) return
      const toggleVoice = () => {
        const on = !c.emulating()
        c.setEmulating(on).then(() => useApp.getState().toast(on ? 'Emulating this voice: height, range and pace count too' : 'Only the melody counts now, whatever the height of your voice'), useApp.getState().fail)
      }
      const act: Record<string, () => void> = {
        ' ': () => c.togglePlay(), r: () => c.main(), n: () => void c.nextAndPractise(),
        ArrowLeft: () => c.step(-1), ArrowRight: () => c.step(1), ArrowUp: () => stepVolume(1), ArrowDown: () => stepVolume(-1),
        m: toggleMute, t: () => { const { settings: s, set } = useApp.getState(); void set({ metronome: !s.metronome }) }, v: toggleVoice, g: () => setView(view === 'words' ? 'curve' : 'words'),
        a: () => void c.hear('original'), s: () => void c.hear('yours'), c: () => void c.hear('corrected'), d: () => void c.hear('both'),
        h: toggleByEar, w: () => c.lookUp(), l: () => c.toggleLoop(), '[': () => stepRate(-1), ']': () => stepRate(1),
        e: () => openLine('edit'), x: () => openLine('split'), f: () => setFocus(!focus), '?': () => setSheet('keys'),
      }
      const f = act[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!f || (e.repeat && !e.key.startsWith('Arrow'))) return
      e.preventDefault()
      f()
    }
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [c, focus, setFocus, view, setView, openLine])

  if (loadError) {
    return <main className="crash"><h1>This can’t be opened</h1><p>{loadError}</p><Button variant="solid" onClick={() => go({ name: 'library' })}>Go to the library</Button></main>
  }
  if (!item) return <main className="studio studio-loading" aria-busy="true" />
  const video = item.kind === 'video'
  const typed = item.source.type === 'voice'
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
        <IconButton label={typed ? 'Back to your sentences' : 'Back to the library'} onClick={() => go({ name: typed ? 'say' : 'library' })}><ArrowLeft size={20} /></IconButton>
        {typed && hideText ? <h1>Your sentence</h1> : <h1 lang="ja" title={item.title}>{item.title}</h1>}
        <EmulateMenu />
        <Button variant="plain" onClick={() => setSheet('subs')}><Captions size={18} aria-hidden />Subtitles</Button>
        <ViewMenu />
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
        <Dialog title="Keyboard shortcuts" onClose={() => setSheet(null)} className="dialog-small">
          <dl className="keys">{KEYS.map(([k, what]) => <div key={k}><dt>{k.split('  ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{what}</dd></div>)}</dl>
        </Dialog>
      )}
    </main>
  )
}

export function Studio({ mediaId, at }: { mediaId: string; at?: number }) {
  const [c, setC] = useState<StudioController | null>(null)
  useEffect(() => {
    const next = new StudioController(mediaId, at)
    setC(next)
    void next.open()
    return () => next.dispose()
  }, [mediaId, at])
  if (!c) return null
  return <StudioContext value={c}><StudioView /></StudioContext>
}
