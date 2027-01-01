import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Captions, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Keyboard, ListVideo, Maximize, Mic, Minimize, Minus, Pause, Play, Plus, RotateCcw, Settings, SquareStack } from 'lucide-react'
import { NO_SIGNS } from '@shared/defaults'
import { Button, IconButton, Popover, Select, Slider, Switch } from '@/components/ui'
import { engine } from '@/lib/engine'
import { clock } from '@/lib/format'
import { useFullscreen } from '@/lib/fullscreen'
import { useShortcutName, useShortcuts } from '@/lib/shortcuts'
import { levelKeys, markOpenWord, sendOpenWord, switchFurigana } from '@/popup/PopupLayer'
import { stepKeys } from '@/popup/step'
import { setHost, usePopup } from '@/popup/store'
import { ShortcutsDialog } from '@/settings/Shortcuts'
import { WatchFurigana } from '@/settings/Furigana'
import { WatchStop } from '@/settings/WatchStop'
import { useJimaku } from '@/jimaku/open'
import { useApp } from '@/store/app'
import { RATES, Volume, stepRate, stepVolume, toggleMute } from '@/studio/Controls'
import { MakeCards } from '@/learn/MakeCards'
import { BackToCards, EndCard, ToLearnLine, useEndCard, useToLearn } from './ToLearn'
import { WatchContext, useWatch, useWatcher } from './context'
import { WatchController } from './controller'
import { pauseOnHover } from './hover'
import { Lines } from './Lines'
import { PLAY, SIGNS, playWay, wayOf, type PlayWay } from './play'
import { Subtitle } from './Subtitle'
import { FindOnJimaku, SubtitlesPanel, WriteSubtitles } from './SubtitlesPanel'

function Position() {
  const c = useWatcher()
  const duration = useWatch((s) => s.item?.durationSec ?? 0)
  const input = useRef<HTMLInputElement>(null)
  const now = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const paint = () => {
      const t = c.media.currentTime
      const el = input.current
      if (!el || el.matches(':active')) return
      el.value = String(t)
      el.style.setProperty('--fill', `${duration ? (t / duration) * 100 : 0}%`)
      el.setAttribute('aria-valuetext', clock(t))
      now.current!.textContent = clock(t)
    }
    paint()
    const timer = setInterval(paint, 200)
    return () => clearInterval(timer)
  }, [c, duration])
  return (
    <div className="timeline">
      <span className="time" ref={now}>0:00</span>
      <div className="timeline-track">
        <input ref={input} type="range" min={0} max={duration || 1} step={0.01} defaultValue={0} aria-label="Position" onKeyDown={(e) => { if (e.key.startsWith('Arrow')) e.preventDefault() }}
          onInput={(e) => {
            const t = +e.currentTarget.value
            e.currentTarget.style.setProperty('--fill', `${duration ? (t / duration) * 100 : 0}%`)
            now.current!.textContent = clock(t)
            c.seek(t)
          }} />
      </div>
      <span className="time">{clock(duration)}</span>
    </div>
  )
}

function View() {
  const { settings: s, set } = useApp()
  return (
    <Popover label="Show and hide" button={<Eye size={19} aria-hidden />} className="icon-btn" align="end">
      {() => (
        <div className="menu-form">
          <Slider label="Size of the subtitles" min={0.6} max={2} step={0.1} value={s.watchSize} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ watchSize: v })} />
          <WatchFurigana />
          <Switch label="Dictionary accent" checked={s.showAccent} onChange={(v) => set({ showAccent: v })} />
          <Switch label="Known words" hint="Marks the words you don’t know well yet" checked={s.knownWords} onChange={(v) => set({ knownWords: v })} />
          <Switch label="Light up words as they’re spoken" hint="Each word fills with color while it is said" checked={s.watchSpoken} onChange={(v) => set({ watchSpoken: v })} />
          <Switch label="Translation" checked={s.showTranslation} onChange={(v) => set({ showTranslation: v })} />
          {s.showTranslation && <Switch label="Blur the translation" hint="Until you point at it" checked={s.watchBlur} onChange={(v) => set({ watchBlur: v })} />}
          <Switch label="Pause while I point at the subtitles" checked={s.watchHoverPause} onChange={(v) => set({ watchHoverPause: v })} />
          <Select label="Signs and songs in the video" value={s.watchSigns} options={SIGNS} onChange={(v) => set({ watchSigns: v as typeof s.watchSigns })} />
          <Switch label="List of lines" checked={s.watchList} onChange={(v) => set({ watchList: v })} />
        </div>
      )}
    </Popover>
  )
}

/** How the video plays: the button shows the way it is on now. */
function PlayWays({ way, play }: { way: PlayWay; play: (way: PlayWay) => void }) {
  return (
    <Popover label="How to play" button={<><span>{PLAY.find((w) => w.value === way)!.label}</span><ChevronDown size={16} aria-hidden /></>} className="btn btn-plain play-ways" align="end">
      {(close) => (
        <>
          <div className="menu" role="group" aria-label="How to play">
            {PLAY.map((w) => <button key={w.value} type="button" aria-pressed={w.value === way} onClick={() => { play(w.value); if (w.value !== 'words') close() }}><span>{w.label}{w.value === way && <Check size={16} aria-hidden />}</span><small>{w.tip}</small></button>)}
          </div>
          {way === 'words' && <div className="menu-form"><WatchStop /></div>}
        </>
      )}
    </Popover>
  )
}

/** In the full screen the controls go away while nobody moves the pointer. */
function useIdle(on: boolean): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    if (!on) return setIdle(false)
    let timer = 0
    const wake = () => { setIdle(false); clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 2500) }
    wake()
    addEventListener('pointermove', wake)
    addEventListener('keydown', wake)
    return () => { clearTimeout(timer); removeEventListener('pointermove', wake); removeEventListener('keydown', wake) }
  }, [on])
  return idle
}

function Failed() {
  const error = useWatch((s) => s.mediaError)
  const item = useWatch((s) => s.item)
  const c = useWatcher()
  if (!error || !item) return null
  const find = () => window.yokuyo.library.findAgain(c.mediaId).then((i) => { if (i) useApp.getState().putItem(i) }, useApp.getState().fail)
  return (
    <div className="video-error" role="alert">
      <p>{item.missing ? 'The file of this video has moved or was deleted.' : error}</p>
      {item.missing && item.source.type === 'local' && <Button onClick={find}>Find it again</Button>}
    </div>
  )
}

function WatchView() {
  const c = useWatcher()
  const { settings: s, set, go, fail, putItem } = useApp()
  const item = useWatch((x) => x.item)
  const loadError = useWatch((x) => x.loadError)
  const mediaError = useWatch((x) => x.mediaError)
  const cuesState = useWatch((x) => x.cuesState)
  const playing = useWatch((x) => x.playing)
  const waiting = useWatch((x) => x.waiting)
  const sending = useWatch((x) => x.sending)
  const count = useWatch((x) => x.cues.length)
  const open = usePopup((x) => x.stack.length > 0)
  const [off, setOff] = useState(false)
  const [keys, setKeys] = useState(false)
  const [full, toggleFull] = useFullscreen()
  const idle = useIdle(full && playing && !open)
  const video = useRef<HTMLDivElement>(null)
  const ready = !!item

  useEffect(() => {
    if (!ready) return
    video.current!.prepend(c.media, c.signs.box)
    return () => { c.media.remove(); c.signs.box.remove() }
  }, [c, ready])
  useEffect(() => setHost({
    mediaId: c.mediaId, cue: (id) => c.s.cues.find((x) => x.id === id), hold: () => c.hold('popup'), release: () => c.release('popup'), card: (o) => c.card(o),
  }), [c])
  const settingsOpen = useApp((x) => !!x.settingsOver)
  useEffect(() => {
    if (!settingsOpen) return
    usePopup.getState().close()
    c.hold('settings')
    return () => c.release('settings')
  }, [c, settingsOpen])
  const finding = useJimaku((x) => !!x.mediaId)
  useEffect(() => {
    if (!finding) return
    usePopup.getState().close()
    c.hold('jimaku')
    return () => c.release('jimaku')
  }, [c, finding])
  const learn = useToLearn()
  const end = useEndCard(learn.count)
  // The words as they were when it was opened: the count goes on meanwhile.
  const [cards, setCards] = useState<typeof learn.source | null>(null)
  /** How many cards are chosen while the window has stepped aside for the video */
  const [aside, setAside] = useState<number | null>(null)
  const makeCards = () => { usePopup.getState().close(); if (aside === null) setCards(learn.source); setAside(null) }
  const watchLine = (from: number, chosen: number) => {
    setAside(chosen)
    c.release('cards')
    const i = c.s.cues.findIndex((x) => x.start === from)
    if (i >= 0) c.go(i); else { c.seek(from); c.play() }
  }
  const making = !!cards && aside === null
  useEffect(() => {
    if (!making) return
    c.hold('cards')
    return () => c.release('cards')
  }, [c, making])
  const hoverPause = s.watchHoverPause
  useEffect(() => (hoverPause ? pauseOnHover({ hold: () => c.hold('hover'), release: () => c.release('hover'), playing: () => !c.media.paused }) : undefined), [c, hoverPause])
  const openSettings = () => go({ name: 'settings', section: 'watching' })
  const now = () => useApp.getState().settings
  useShortcuts('watch', {
    play: () => { usePopup.getState().close(); c.toggle() }, original: () => c.replay(), back: () => c.step(-1), forward: () => c.step(1),
    louder: () => stepVolume(1), quieter: () => stepVolume(-1), mute: toggleMute, slower: () => stepRate(-1), faster: () => stepRate(1),
    // Without word statuses no line would pause for its words.
    watchPlay: () => { const ways = PLAY.filter((p) => p.value !== 'words' || now().knownWords); void set(playWay(ways[(ways.findIndex((p) => p.value === wayOf(now())) + 1) % ways.length].value)) },
    ankiCard: () => { if (!sendOpenWord()) void c.card() }, ankiCheck: () => { if (!sendOpenWord(true)) void c.card({ check: true }) }, known: markOpenWord, wordFurigana: switchFurigana, ...levelKeys, ...stepKeys, ankiAdd: () => void c.card({ last: true }), practiceLine: () => c.practice(), loopLine: () => c.practice(true),
    subtitles: () => setOff((v) => !v), translation: () => void set({ showTranslation: !now().showTranslation }), lines: () => void set({ watchList: !now().watchList }),
    signs: () => {
      // With “None” chosen for this video, the key brings its signs back.
      const none = c.s.item?.signsSubtitleId === NO_SIGNS
      if (none) void window.yokuyo.library.update(c.mediaId, { signsSubtitleId: undefined }).then(putItem).catch(fail)
      if (!none || now().watchSigns === 'off') void set({ watchSigns: now().watchSigns === 'off' ? 'all' : 'off' })
    },
    earlier: () => void c.nudge(-100).catch(fail), later: () => void c.nudge(100).catch(fail), beginsHere: () => void c.startsNow().catch(fail),
    stop: () => (end.shown ? end.close() : full ? toggleFull() : false), fullScreen: toggleFull, list: () => setKeys(true), settings: openSettings,
  })
  // When “Pause for certain words” lacks Known words, the menu says so itself and has the button.
  const play = (way: PlayWay) => void set(playWay(way))
  const loopKey = useShortcutName('loopLine')

  if (loadError) return <main className="crash"><h1>This can’t be opened</h1><p>{loadError}</p><Button variant="solid" onClick={() => go({ name: 'library' })}>Go to the library</Button></main>
  if (!item) return <main className="watch" aria-busy="true" />
  const list = (s.watchList || aside !== null) && !full && count > 0
  const back = item.source.type === 'jellyfin' && s.jellyfin
  return (
    <main className={`watch ${full ? 'is-full' : ''} ${idle ? 'is-idle' : ''} ${list ? 'has-list' : ''}`}>
      <header className="studio-bar watch-bar">
        <div className="watch-bar-side">
        <IconButton label={back ? 'Back to Jellyfin' : 'Back to the library'} onClick={() => go(back ? { name: 'jellyfin' } : { name: 'library' })}><ArrowLeft size={20} /></IconButton>
        <h1 lang="ja" title={item.title}>{item.title}</h1>
        </div>
        <div className="watch-bar-side watch-bar-right">
        {count > 0 && <PlayWays way={wayOf(s)} play={play} />}
        {count > 0 && <Button variant="voice" shortcut="practiceLine" tip={loopKey ? `Say this line yourself, or loop it (${loopKey})` : 'Say this line yourself, or loop it'} onClick={() => c.practice()}><Mic size={18} aria-hidden />Practice</Button>}
        <Popover label="Subtitles" button={<><Captions size={18} aria-hidden /><span>Subtitles</span></>} className="btn btn-plain" align="end">{(close) => <SubtitlesPanel close={close} />}</Popover>
        <View />
        <IconButton label="Settings" shortcut="settings" onClick={openSettings}><Settings size={19} /></IconButton>
        <IconButton label="Keyboard shortcuts" shortcut="list" onClick={() => setKeys(true)}><Keyboard size={19} /></IconButton>
        </div>
      </header>
      <div className="watch-video" ref={video} onClick={(e) => { if (e.target === c.media || e.target === e.currentTarget) { if (usePopup.getState().stack.length) return; c.toggle() } }} onDoubleClick={(e) => { if (e.target === c.media) toggleFull() }}>
        {mediaError ? <Failed /> : waiting && <span className="watch-waiting" role="status">Loading</span>}
        <Subtitle off={off} both={s.showTranslation} />
        {aside !== null && full && <div className="watch-back"><BackToCards cards={aside} back={makeCards} /></div>}
        {end.shown && aside === null && <EndCard count={learn.count} close={end.close} again={end.again} make={makeCards} />}
      </div>
      {list && <Lines top={<ToLearnLine count={learn.count} all={learn.all} aside={aside} make={makeCards} back={makeCards} />} />}
      <footer className="watch-foot">
        <Position />
        <div className="transport watch-controls">
          <div className="transport-side">
            <IconButton label="Previous line" shortcut="back" onClick={() => c.step(-1)}><ChevronLeft size={22} /></IconButton>
            <IconButton label={playing ? 'Pause' : 'Play'} shortcut="play" className="play-btn" onClick={() => c.toggle()}>{playing ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} />}</IconButton>
            <IconButton label="Next line" shortcut="forward" onClick={() => c.step(1)}><ChevronRight size={22} /></IconButton>
            <IconButton label="Hear this line again" shortcut="original" disabled={!count} onClick={() => c.replay()}><RotateCcw size={18} /></IconButton>
            <div className="rate" role="group" aria-label="Speed">
              <IconButton label="Slower" shortcut="slower" disabled={s.playbackRate <= RATES[0]} onClick={() => stepRate(-1)}><Minus size={16} /></IconButton>
              <button type="button" className="rate-now" data-tip="Back to normal speed" onClick={() => set({ playbackRate: 1 })}>{s.playbackRate}×</button>
              <IconButton label="Faster" shortcut="faster" disabled={s.playbackRate >= RATES[RATES.length - 1]} onClick={() => stepRate(1)}><Plus size={16} /></IconButton>
            </div>
          </div>
          {!count && cuesState === 'none' ? <div className="watch-find"><FindOnJimaku item={item} /><WriteSubtitles item={item} /></div> : <span />}
          <div className="transport-side transport-right">
            {s.anki.enabled && count > 0 && <IconButton label="Anki card for this line" shortcut="ankiCard" disabled={sending} onClick={() => c.card()}><SquareStack size={19} /></IconButton>}
            <Volume />
            {count > 0 && !full && <IconButton label="List of lines" shortcut="lines" pressed={s.watchList} onClick={() => set({ watchList: !s.watchList })}><ListVideo size={19} /></IconButton>}
            <IconButton label={full ? 'Leave the full screen' : 'Full screen'} shortcut="fullScreen" onClick={toggleFull}>{full ? <Minimize size={19} /> : <Maximize size={19} />}</IconButton>
          </div>
        </div>
      </footer>
      {cards && <MakeCards sources={{ all: cards }} aside={aside !== null} watch={watchLine} onClose={() => setCards(null)} />}
      {keys && <ShortcutsDialog screen="watch" onClose={() => setKeys(false)} />}
    </main>
  )
}

export function Watch({ mediaId, at }: { mediaId: string; at?: number }) {
  const [c, setC] = useState<WatchController | null>(null)
  useEffect(() => {
    // Nobody is graded here, so the pitch model can go until the next practice.
    engine.lighten()
    const next = new WatchController(mediaId, at)
    setC(next)
    void next.open()
    return () => next.dispose()
  }, [mediaId, at])
  if (!c) return null
  return <WatchContext value={c}><WatchView /></WatchContext>
}
