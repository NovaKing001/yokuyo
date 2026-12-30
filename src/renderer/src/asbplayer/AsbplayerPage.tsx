import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Check, Copy, RefreshCw, RotateCcw, Mic } from 'lucide-react'
import type { AsbLine, AsbMined, AsbStatus, AsbTaken, AsbVideo } from '@shared/types'
import { Button, IconButton, Progress, Segmented, Select, Switch } from '@/components/ui'
import { clock, message } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { reducedMotion } from '@/lib/theme'
import { useApp } from '@/store/app'
import { lineAt } from './current'

const api = () => window.yokuyo.asbplayer

/** Runs f now and again after each pause, one at a time. */
function useRepeat(f: () => Promise<void>, ms: number, on: boolean) {
  const latest = useRef(f)
  latest.current = f
  useEffect(() => {
    if (!on) return
    let live = true
    let timer = 0
    const go = async () => { await latest.current(); if (live) timer = window.setTimeout(go, ms) }
    void go()
    return () => { live = false; clearTimeout(timer) }
  }, [ms, on])
}

export function useAsbStatus(): AsbStatus | null {
  const [status, setStatus] = useState<AsbStatus | null>(null)
  useEffect(() => {
    let live = true
    const off = api().onChange((s) => setStatus(s))
    api().status().then((s) => { if (live) setStatus((had) => had ?? s) }, () => {})
    return () => { live = false; off() }
  }, [])
  return status
}

function Address({ address }: { address: string }) {
  const toast = useApp((s) => s.toast)
  return (
    <span className="asb-address"><code>{address}</code>
      <IconButton label="Copy the address" onClick={() => navigator.clipboard.writeText(address).then(() => toast('Copied the address', 'good'), () => toast('The address could not be copied.', 'error'))}><Copy size={16} /></IconButton>
    </span>
  )
}

export function PortSetting() {
  const { settings: s, set, toast } = useApp()
  return (
    <label className="field asb-port"><span className="field-label">Port</span>
      <input key={s.asbplayerPort} type="text" inputMode="numeric" defaultValue={s.asbplayerPort} onBlur={(e) => {
        const n = Number(e.target.value)
        if (n === s.asbplayerPort) return
        if (Number.isInteger(n) && n >= 1024 && n <= 65535) return void set({ asbplayerPort: n })
        e.target.value = String(s.asbplayerPort)
        toast('A port is a number from 1024 to 65535.', 'info')
      }} /></label>
  )
}

function Setup({ status }: { status: AsbStatus }) {
  const { set, settings } = useApp()
  return (
    <section className="asb-setup">
      <ol>
        <li className={status.on && !status.error ? 'is-done' : ''}>
          <Switch label="Let asbplayer connect to Yokuyo" hint="Only browser extensions on this computer can connect." checked={settings.asbplayer} onChange={(v) => set({ asbplayer: v })} />
          {status.error && <div className="asb-problem" role="alert"><p className="is-error">{status.error}</p><div className="row"><PortSetting /><Button onClick={() => set({ asbplayer: true })}>Try again</Button></div></div>}
        </li>
        <li>
          <p>In your browser, open asbplayer’s settings and go to <b>Misc</b>. Turn on <b>Enable WebSocket client</b>, near the bottom. The address below it should be:</p>
          <Address address={status.address} />
        </li>
        <li><p>Open a video with subtitles loaded in asbplayer, as usual. In Chrome, click the asbplayer button at the top right of the browser once on that tab: Chrome only lets it record sound after that.</p></li>
      </ol>
      {status.on && !status.error && <div className="asb-waiting" role="status"><Progress label="Waiting for asbplayer" /><p>Waiting for asbplayer. It can take ten seconds to connect.</p></div>}
      <p className="quiet">Yokuyo takes the place of the asbplayer add-on for Anki here, so only one of the two can be connected at a time. You need asbplayer 1.24 or newer.</p>
    </section>
  )
}

const Row = memo(function Row({ line, index, current, busy, disabled, onTake }: { line: AsbLine; index: number; current: boolean; busy: boolean; disabled: boolean; onTake: (line: AsbLine, again?: boolean) => void }) {
  return (
    <li className={current ? 'is-current' : ''} data-line={index} aria-current={current || undefined}>
      <button type="button" className="asb-line" disabled={disabled} onClick={() => onTake(line)}>
        <span className="time">{clock(line.start)}</span>
        <span className="asb-text"><span lang="ja">{line.text.replace(/\n/g, ' ')}</span>{line.translation && <small>{line.translation.replace(/\n/g, ' ')}</small>}</span>
        <span className="asb-do">{busy ? 'Recording' : line.taken ? <><Check size={16} aria-hidden />Open</> : 'Practice'}</span>
      </button>
      {line.taken && <IconButton label="Record it again" disabled={disabled} onClick={() => onTake(line, true)}><RotateCcw size={16} /></IconButton>}
    </li>
  )
})

function Watching({ status, busy, run }: { status: AsbStatus; busy: string | null; run: Run }) {
  const [videos, setVideos] = useState<AsbVideo[] | null>(null)
  const [chosen, setChosen] = useState<string>()
  const [lines, setLines] = useState<AsbLine[] | null>(null)
  const [index, setIndex] = useState(-1)
  const [problem, setProblem] = useState<string | null>(null)
  const box = useRef<HTMLOListElement>(null)
  const touched = useRef(-Infinity)
  const revision = useRef<number>(undefined)
  const video = videos?.find((v) => v.id === chosen) ?? videos?.[0]
  const id = video?.id
  const current = useRef(id)
  current.current = id

  useRepeat(async () => {
    try { setVideos(await api().videos()); setProblem(null) } catch (e) { setProblem(message(e)) }
  }, 4000, true)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const next = await api().lines(id)
      if (current.current === id) setLines(next)
    } catch (e) { if (current.current === id) setProblem(message(e)) }
  }, [id])
  useEffect(() => { setLines(null); setIndex(-1); revision.current = undefined; void load() }, [load, video?.subtitles])

  useRepeat(async () => {
    const at = await api().position(id!).catch(() => null)
    if (!at || current.current !== id) return
    if (revision.current !== undefined && revision.current !== at.revision) void load()
    revision.current = at.revision
    setIndex(lineAt(lines ?? [], at.sec))
  }, 500, !!id && !!lines?.length && !!status.follows && !busy)

  useEffect(() => {
    const el = box.current
    const row = el?.querySelector<HTMLElement>(`[data-line="${index}"]`)
    if (!el || !row || performance.now() - touched.current < 5000) return
    el.scrollTo({ top: row.offsetTop - (el.clientHeight - row.offsetHeight) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [index, lines])

  const take = useCallback((line: AsbLine, again = false) => {
    if (id) void run(line.key, () => api().take(id, line.key, again)).then((ok) => { if (ok) setLines((all) => all?.map((l) => (l.key === line.key ? { ...l, taken: true } : l)) ?? null) })
  }, [id, run])

  if (!videos) return problem ? <p className="is-error" role="alert">{problem}</p> : <p className="quiet" role="status">Asking asbplayer what is open</p>
  if (!video) return <p className="asb-none">asbplayer is connected, but no video is open. Open one in your browser and load its subtitles in asbplayer.</p>
  const now = lines?.[index]
  return (
    <>
      <div className="asb-video">
        {videos.length > 1 ? <Select hideLabel label="Video" value={video.id} onChange={setChosen} options={videos.map((v) => ({ value: v.id, label: v.title }))} /> : <h2 lang="ja">{video.title}</h2>}
      </div>
      {problem && <p className="is-error" role="alert">{problem}</p>}
      {now && (
        <div className="asb-now">
          <div><small>{busy === now.key ? 'Recording this line in your browser' : 'On screen now'}</small><p lang="ja">{now.text}</p>{now.translation && <p className="quiet">{now.translation}</p>}</div>
          <Button variant="voice" disabled={!!busy} onClick={() => take(now)}><Mic size={17} aria-hidden />{now.taken ? 'Open this line' : 'Practice this line'}</Button>
        </div>
      )}
      {lines?.length ? (
        <ol className="asb-lines" ref={box} aria-label="Lines" onWheel={() => { touched.current = performance.now() }} onPointerDown={() => { touched.current = performance.now() }}>
          {lines.map((l, i) => <Row key={l.key} line={l} index={i} current={i === index} busy={busy === l.key} disabled={!!busy} onTake={take} />)}
        </ol>
      ) : <p className="asb-none">{lines ? 'This video has no subtitles in asbplayer yet. Load them there, and the lines appear here.' : 'Loading the lines'}</p>}
    </>
  )
}

/** Shown when a recording takes longer than the line does: the reason is nearly always in the browser. */
function Slow({ busy }: { busy: string | null }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!busy) return
    const timer = setTimeout(() => setSlow(true), 7000)
    return () => clearTimeout(timer)
  }, [busy])
  return slow ? <p className="asb-slow" role="status">Still recording. If your browser shows “Enable audio recording”, click the asbplayer button at its top right.</p> : null
}

function Mined({ busy, run }: { busy: string | null; run: Run }) {
  const [cards, setCards] = useState<AsbMined[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(async () => {
    try { setCards(await api().mined()); setProblem(null) } catch (e) { setProblem(message(e)) }
  }, [])
  useEffect(() => {
    void load()
    addEventListener('focus', load) // back from the browser, perhaps with a new card
    return () => removeEventListener('focus', load)
  }, [load])
  return (
    <>
      <div className="asb-video"><p>The last lines you mined in asbplayer. Yokuyo uses the sound that was recorded with them.</p><Button onClick={load}><RefreshCw size={16} aria-hidden />Refresh</Button></div>
      {problem && <p className="is-error" role="alert">{problem}</p>}
      {cards?.length ? (
        <ol className="asb-lines">
          {cards.map((c) => (
            <li key={c.id}>
              <button type="button" className="asb-line" disabled={!!busy} onClick={() => void run(c.id, () => api().takeMined(c.id)).then((ok) => { if (ok) setCards((all) => all?.map((x) => (x.id === c.id ? { ...x, taken: true } : x)) ?? null) })}>
                <span className="asb-text"><span lang="ja">{c.text.replace(/\n/g, ' ')}</span>{c.site && <small>{c.site}</small>}</span>
                <span className="asb-do">{busy === c.id ? 'Adding' : c.taken ? <><Check size={16} aria-hidden />Open</> : 'Practice'}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : !problem && <p className="asb-none">{cards ? 'No mined lines with sound yet.' : 'Asking asbplayer for them'}</p>}
    </>
  )
}

type Run = (key: string, f: () => Promise<AsbTaken>) => Promise<boolean>

export function AsbplayerPage() {
  const { go, fail, toast, set } = useApp()
  const status = useAsbStatus()
  const [view, setView] = useLocal<'video' | 'mined'>('yokuyo.asbView', 'video')
  const [open, setOpen] = useLocal('yokuyo.asbOpen', true)
  const [busy, setBusy] = useState<string | null>(null)
  const here = useRef(true)
  const opening = useRef(open)
  opening.current = open
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const run: Run = useCallback(async (key, f) => {
    setBusy(key)
    try {
      const { mediaId, at } = await f()
      const show = () => go({ name: 'studio', mediaId, at, from: 'asbplayer' })
      if (here.current && opening.current) show()
      else toast('The line is in your library', 'good', { label: 'Practice', run: show })
      return true
    } catch (e) { fail(e); return false } finally { setBusy(null) }
  }, [go, fail, toast])

  let body: ReactNode = null
  if (status && (!status.connected || status.error)) body = <Setup status={status} />
  else if (status?.old) body = <p className="asb-none">asbplayer is connected, but it is too old to pass on sound. Update it to 1.24 or newer in your browser, then reload the page with the video.</p>
  else if (status) body = (
    <section className="asb-main">
      <div className="asb-tools">
        <Segmented label="Lines from" value={view} onChange={setView} options={[{ value: 'video', label: 'What I’m watching' }, { value: 'mined', label: 'Lines I mined' }]} />
        <Switch label="Open a line right away" checked={open} onChange={setOpen} />
        <Button variant="plain" onClick={() => set({ asbplayer: false })}>Disconnect</Button>
      </div>
      <Slow busy={busy} />
      {view === 'video' ? <Watching status={status} busy={busy} run={run} /> : <Mined busy={busy} run={run} />}
    </section>
  )
  return (
    <main className="page asb-page">
      <div className="asb-title"><IconButton label="Back to the library" onClick={() => go({ name: 'library' })}><ArrowLeft size={20} /></IconButton><h1>From asbplayer</h1></div>
      <p className="page-lead">Practice a line from the video you are watching in your browser. asbplayer plays it once to record it, and no Anki card is made.</p>
      {body}
    </main>
  )
}
