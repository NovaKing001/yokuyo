import { useEffect, useMemo, useState } from 'react'
import type { MediaKind, ProbeResult, RemoteSubtitle } from '@shared/types'
import { Button, Progress, Segmented, Select } from '@/components/ui'
import { useApp } from '@/store/app'
import { clock, message, plural } from '@/lib/format'
import { preselectSubtitles, shortSubtitleList, subKey } from '@/lib/youtube'

export function SubtitleChoices({ subs, chosen, onToggle }: { subs: RemoteSubtitle[]; chosen: Set<string>; onToggle: (k: string) => void }) {
  const [all, setAll] = useState(false)
  const short = useMemo(() => shortSubtitleList(subs), [subs])
  const list = all ? subs : short.slice(0, 6)
  if (!subs.length) return <p className="quiet">This video has no subtitles. That’s fine: Yokuyo can find the phrases by their pauses.</p>
  return (
    <fieldset className="sub-choices">
      <legend className="field-label">Subtitles</legend>
      {list.map((s) => {
        const k = subKey(s)
        return (
          <label key={k} className="check">
            <input type="checkbox" checked={chosen.has(k)} onChange={() => onToggle(k)} />
            <span>{s.label}{s.auto && <small>made automatically</small>}</span>
          </label>
        )
      })}
      {!list.length && <p className="quiet">No Japanese or English subtitles here. Without them, Yokuyo finds the phrases by their pauses.</p>}
      {(subs.length > list.length || all) && <Button variant="plain" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${subs.length}`}</Button>}
    </fieldset>
  )
}

export function LinkSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const { fail, tools, toast } = useApp()
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [kind, setKind] = useState<MediaKind>('video')
  const [height, setHeight] = useState('720')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [entries, setEntries] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setError(null)
    window.yokuyo.youtube.probe(url).then((p) => {
      if (!live) return
      setProbe(p)
      setChosen(new Set(preselectSubtitles(p.subtitles).map(subKey)))
      setHeight(String(p.heights.find((h) => h <= 720) ?? p.heights[p.heights.length - 1] ?? 720))
      if (!p.heights.length && !p.playlist) setKind('audio')
      if (p.playlist) setEntries(new Set(p.playlist.entries.slice(0, 1).map((e) => e.url)))
      void useApp.getState().refreshTools()
    }, (e: unknown) => live && setError(message(e)))
    return () => { live = false }
  }, [url, attempt])

  const toggle = (set: Set<string>, k: string) => {
    const next = new Set(set)
    if (!next.delete(k)) next.add(k)
    return next
  }

  if (error) {
    return (
      <div className="link-sheet link-sheet-note" role="alert">
        <p><strong>This link could not be read</strong>{error}</p>
        <div className="row"><Button variant="solid" onClick={() => setAttempt(attempt + 1)}>Try again</Button><Button variant="plain" onClick={onClose}>Close</Button></div>
      </div>
    )
  }
  if (!probe) {
    const first = tools && !tools.ytdlp.ok
    return (
      <div className="link-sheet link-sheet-note" role="status">
        <p><strong>{first ? 'Setting up the YouTube downloader' : 'Looking it up'}</strong>{first ? 'Yokuyo uses yt-dlp for this and is fetching it now. It happens once and takes a moment.' : 'Checking the qualities and subtitles on offer.'}</p>
        <Progress label="Looking up the link" />
        <Button variant="plain" onClick={onClose}>Cancel</Button>
      </div>
    )
  }

  const list = probe.playlist?.entries
  const download = async () => {
    setBusy(true)
    const subtitles = list
      ? [{ lang: 'ja', auto: false }, { lang: 'ja', auto: true }].filter((s) => chosen.size === 0 || chosen.has(subKey(s)) || !probe.subtitles.length)
      : probe.subtitles.filter((s) => chosen.has(subKey(s))).map(({ lang, auto }) => ({ lang, auto }))
    const base = { kind, maxHeight: kind === 'video' ? +height : undefined, subtitles }
    try {
      if (list) for (const e of list.filter((x) => entries.has(x.url))) await window.yokuyo.youtube.download({ ...base, url: e.url, title: e.title })
      else await window.yokuyo.youtube.download({ ...base, url: probe.url, title: probe.title })
      toast(list ? `Downloading ${plural(entries.size, 'video')}` : 'Download started')
      onClose()
    } catch (e) {
      setBusy(false)
      fail(e)
    }
  }

  const heights = probe.heights.length ? probe.heights : [1080, 720, 480, 360]
  return (
    <div className="link-sheet">
      {probe.thumbnail && <img className="link-thumb" src={probe.thumbnail} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
      <div className="link-main">
        <h2 lang="ja">{probe.playlist?.title ?? probe.title}</h2>
        <p className="quiet">{list ? plural(list.length, 'video') : <>{probe.channel}<span className="time">{clock(probe.durationSec)}</span></>}</p>
        {list && (
          <div className="playlist">
            <div className="row">
              <Button variant="plain" onClick={() => setEntries(new Set(entries.size === list.length ? [] : list.map((e) => e.url)))}>{entries.size === list.length ? 'Select none' : 'Select all'}</Button>
              <span className="quiet">{entries.size} selected</span>
            </div>
            <ul>{list.map((e) => (
              <li key={e.url}><label className="check"><input type="checkbox" checked={entries.has(e.url)} onChange={() => setEntries(toggle(entries, e.url))} />
                <span lang="ja">{e.title}</span>{e.durationSec !== undefined && <span className="time">{clock(e.durationSec)}</span>}</label></li>
            ))}</ul>
          </div>
        )}
        <div className="link-options">
          <Segmented label="What to download" value={kind} onChange={setKind} options={[{ value: 'video', label: 'Video' }, { value: 'audio', label: 'Audio only' }]} />
          {kind === 'video' && <Select hideLabel label="Quality" value={height} onChange={setHeight} options={heights.map((h) => ({ value: String(h), label: `${h}p` }))} />}
        </div>
        {list ? <p className="quiet">Japanese subtitles are fetched where a video has them.</p>
          : <SubtitleChoices subs={probe.subtitles} chosen={chosen} onToggle={(k) => setChosen(toggle(chosen, k))} />}
        <div className="row">
          <Button variant="solid" disabled={busy || (!!list && !entries.size)} onClick={download}>{list && entries.size > 1 ? `Download ${entries.size}` : 'Download'}</Button>
          <Button variant="plain" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </div>
  )
}
