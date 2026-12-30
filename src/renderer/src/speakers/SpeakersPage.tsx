import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, X, Mic } from 'lucide-react'
import type { MediaItem, Speaker, TakeMeta } from '@shared/types'
import { Button, Dialog, IconButton, Select, Switch } from '@/components/ui'
import { ago, message, plural } from '@/lib/format'
import { channelOf, closeness, learnerHz, profileOf, semitones, shiftTo, speakerOf, suggested } from '@/lib/speakers'
import { Artwork } from '@/library/Artwork'
import { byDay } from '@/progress/stats'
import { ScoreChart } from '@/progress/charts'
import { HeightSetting, heightText, VoiceParts } from '@/studio/Emulate'
import { useApp } from '@/store/app'
import { AccentPanel } from './AccentPanel'

/** Both voices on one scale of height, theirs with its range. */
function HeightScale({ hz, range, mine, aim, latest }: { hz: number; range: number; mine: number; aim: number; latest?: number }) {
  const all = [hz, mine || hz, aim, latest ?? hz].map((v) => semitones(v, 110))
  const lo = Math.min(...all) - range / 2 - 3
  const hi = Math.max(...all) + range / 2 + 3
  const W = 640
  const x = (v: number) => 12 + ((semitones(v, 110) - lo) / (hi - lo)) * (W - 24)
  const wide = (range / (hi - lo)) * (W - 24)
  const ticks = [60, 80, 100, 150, 200, 300, 400, 600].filter((v) => x(v) > 20 && x(v) < W - 20)
  const text = [`Their voice around ${Math.round(hz)} hertz`, mine && `yours around ${Math.round(mine)}`, latest && `in your latest takes around ${Math.round(latest)}`].filter(Boolean).join(', ')
  return (
    <svg className="height-scale" viewBox={`0 0 ${W} 92`} role="img" aria-label={text}>
      {ticks.map((v) => <g key={v}><line x1={x(v)} x2={x(v)} y1={14} y2={66} className="chart-grid" /><text x={x(v)} y={86} textAnchor="middle" className="chart-tick">{v} Hz</text></g>)}
      <rect className="is-theirs" x={x(hz) - wide / 2} y={24} width={wide} height={32} rx={16} />
      {Math.abs(aim - hz) > 1 && <rect className="is-aim" x={x(aim) - wide / 2} y={24} width={wide} height={32} rx={16} />}
      {mine > 0 && <line className="is-usual" x1={x(mine)} x2={x(mine)} y1={18} y2={62} />}
      {latest !== undefined && <circle className="is-latest" cx={x(latest)} cy={40} r={8} />}
    </svg>
  )
}

function Rename({ speaker, onClose }: { speaker: Speaker; onClose: () => void }) {
  const fail = useApp((s) => s.fail)
  const [name, setName] = useState(speaker.name)
  const save = () => { onClose(); window.yokuyo.speakers.update(speaker.id, { name }).catch(fail) }
  return (
    <Dialog title="Rename" onClose={onClose} className="dialog-small" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!name.trim()} onClick={save}>Save</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) save() }}><label className="field"><span className="field-label">Name</span><input data-autofocus type="text" lang="ja" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label></form>
    </Dialog>
  )
}

function AddRecordings({ speaker, onClose }: { speaker: Speaker; onClose: () => void }) {
  const { items, speakers, fail } = useApp()
  const [picked, setPicked] = useState<string[]>([])
  const free = items.filter((m) => m.source.type !== 'voice' && !speaker.mediaIds.includes(m.id))
  const add = () => { onClose(); window.yokuyo.speakers.update(speaker.id, { mediaIds: [...speaker.mediaIds, ...picked] }).catch(fail) }
  return (
    <Dialog title={`Where else does ${speaker.name} speak?`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!picked.length} onClick={add}>{picked.length ? `Add ${plural(picked.length, 'recording')}` : 'Add'}</Button></>}>
      {free.length ? <div className="speaker-pick">{free.map((m) => {
        const other = speakerOf(speakers, m.id)
        return (
          <label key={m.id} className="check"><input type="checkbox" checked={picked.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id] : picked.filter((x) => x !== m.id))} />
            <span><span lang="ja">{m.title}</span><small>{other ? `Now with ${other.name}` : channelOf(m)}</small></span></label>
        )
      })}</div> : <p>Everything in your library is on their list already.</p>}
    </Dialog>
  )
}

function SpeakerSection({ speaker, takes }: { speaker: Speaker; takes: TakeMeta[] }) {
  const { items, speakers, settings, go, fail } = useApp()
  const [sheet, setSheet] = useState<'name' | 'add' | 'stop' | null>(null)
  const update = (patch: Parameters<typeof window.yokuyo.speakers.update>[1]) => window.yokuyo.speakers.update(speaker.id, patch).catch(fail)
  const media = speaker.mediaIds.flatMap((id) => items.find((m) => m.id === id) ?? []).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
  const more = suggested(speakers, items, speaker).slice(0, 6)
  const profile = profileOf(speaker)
  const mine = learnerHz()
  const shift = profile ? shiftTo(profile.hz, mine, settings.emulateHeight) ?? 0 : 0
  const close = useMemo(() => closeness(speaker, takes), [speaker, takes])
  // The day's average of how close the voice was, in the shape the chart of the scores wants.
  const days = useMemo(() => [...byDay(takes.flatMap((t) => (t.voice && speaker.mediaIds.includes(t.mediaId) ? [{ ...t, total: t.voice.score }] : []))).values()].filter((d) => d.lines).sort((a, b) => a.at - b.at), [speaker, takes])
  const lines = (m: MediaItem) => new Set(takes.filter((t) => t.mediaId === m.id).map((t) => t.cueId)).size
  const change = close?.before === undefined ? 0 : close.now.score - close.before
  return (
    <section className="speaker" aria-labelledby={`sp-${speaker.id}`}>
      <div className="speaker-head">
        <h2 id={`sp-${speaker.id}`} lang="ja">{speaker.name}</h2>
        <IconButton label="Rename" onClick={() => setSheet('name')}><Pencil size={16} /></IconButton>
        {media[0] && <Button variant="voice" onClick={() => go({ name: 'studio', mediaId: media[0].id })}><Mic size={17} aria-hidden />Keep practicing</Button>}
      </div>
      <div className="speaker-body">
        <div className="speaker-voice">
          <h3>The voice</h3>
          {profile ? (
            <>
              <p>{heightText(profile.hz, mine, settings.emulateHeight)} It moves over about {plural(Math.round(profile.range), 'semitone')} in a line{profile.pace ? `, at ${profile.pace.toFixed(1)} kana a second` : ''}.</p>
              <HeightScale hz={profile.hz} range={profile.range} mine={mine} aim={profile.hz * 2 ** (shift / 12)} latest={close ? profile.hz * 2 ** ((close.now.shift + close.now.height) / 12) : undefined} />
              <p className="scale-key"><i className="is-theirs" />Theirs{shift !== 0 && <><i className="is-aim" />Your aim</>}{mine > 0 && <><i className="is-usual" />Your usual voice</>}{close && <><i className="is-latest" />Your latest takes</>}</p>
            </>
          ) : <p className="quiet">Open one of their recordings once, and their height, range and pace are measured.</p>}
          <Switch label="Emulate this voice" hint="In all of their recordings. Turn it off to be graded on the melody alone" checked={speaker.emulate} onChange={(emulate) => update({ emulate })} />
          {speaker.emulate && <HeightSetting />}
        </div>
        <div className="speaker-close">
          <h3>How close you are</h3>
          {close ? (
            <>
              <p className="speaker-score"><b>{Math.round(close.now.score)}</b><span>{close.count > 20 ? 'Average of your last 20 lines' : `Average of ${plural(close.count, 'line')}`}{Math.abs(change) >= 3 && <small className={change > 0 ? 'is-better' : ''}>{Math.round(Math.abs(change))} points {change > 0 ? 'closer than' : 'further away than'} in the lines before</small>}</span></p>
              <VoiceParts voice={close.now} />
              {days.length >= 2 && <ScoreChart days={days} />}
            </>
          ) : <p className="quiet">{speaker.emulate ? 'Practice a line of theirs, and this shows how your height, range and pace compare.' : 'This fills up while you emulate their voice.'}</p>}
        </div>
      </div>
      <AccentPanel speaker={speaker} media={media} />
      <h3>Their recordings</h3>
      <ul className="speaker-media">
        {media.map((m) => (
          <li key={m.id}>
            <button type="button" className="shelf-open" onClick={() => go({ name: 'studio', mediaId: m.id })}>
              <Artwork item={m} />
              <span className="shelf-text"><strong lang="ja" title={m.title}>{m.title}</strong><span className="shelf-meta"><span>{lines(m) ? `${plural(lines(m), 'line')} practiced` : 'Not practiced yet'}</span>{m.lastOpenedAt && <span>{ago(m.lastOpenedAt)}</span>}</span></span>
            </button>
            <IconButton label="Someone else speaks here" onClick={() => update({ mediaIds: speaker.mediaIds.filter((id) => id !== m.id) })}><X size={17} /></IconButton>
          </li>
        ))}
        {more.map((m) => (
          <li key={m.id} className="is-suggested">
            <div className="shelf-open"><Artwork item={m} /><span className="shelf-text"><strong lang="ja" title={m.title}>{m.title}</strong><span className="shelf-meta"><span>From the same channel</span></span></span></div>
            <Button onClick={() => update({ mediaIds: [...speaker.mediaIds, m.id] })}><Plus size={16} aria-hidden />Add</Button>
          </li>
        ))}
      </ul>
      {!media.length && <p className="quiet">None of their recordings is in your library.</p>}
      <div className="row"><Button onClick={() => setSheet('add')}><Plus size={16} aria-hidden />Add recordings</Button><Button variant="plain" onClick={() => setSheet('stop')}>Stop following</Button></div>
      {sheet === 'name' && <Rename speaker={speaker} onClose={() => setSheet(null)} />}
      {sheet === 'add' && <AddRecordings speaker={speaker} onClose={() => setSheet(null)} />}
      {sheet === 'stop' && (
        <Dialog title={`Stop following ${speaker.name}?`} onClose={() => setSheet(null)} className="dialog-small" footer={<><Button onClick={() => setSheet(null)}>Keep following</Button><Button variant="solid" onClick={() => { setSheet(null); window.yokuyo.speakers.remove(speaker.id).catch(fail) }}>Stop</Button></>}>
          <p>Their recordings and your takes stay in the library.</p>
        </Dialog>
      )}
    </section>
  )
}

function NewSpeaker({ first }: { first: boolean }) {
  const { items, speakers, fail } = useApp()
  const free = items.filter((m) => m.source.type !== 'voice' && !speakerOf(speakers, m.id))
  const [id, setId] = useState('')
  const item = free.find((m) => m.id === id) ?? free[0]
  const [typed, setTyped] = useState<string | null>(null)
  if (!item) return first ? <p>Add a video or a sound file of them to your library first.</p> : null
  const name = typed ?? channelOf(item) ?? ''
  const follow = () => { setTyped(null); window.yokuyo.speakers.add(name, [item.id]).catch(fail) }
  return (
    <form className="new-speaker" onSubmit={(e) => { e.preventDefault(); if (name.trim()) follow() }}>
      <Select label="A recording of them" value={item.id} onChange={(v) => { setId(v); setTyped(null) }} options={free.map((m) => ({ value: m.id, label: m.title }))} />
      <label className="field"><span className="field-label">Their name</span><input type="text" lang="ja" maxLength={80} value={name} placeholder="Name of the speaker" onChange={(e) => setTyped(e.target.value)} /></label>
      <Button type="submit" variant={first ? 'solid' : 'soft'} disabled={!name.trim()}>Follow this speaker</Button>
    </form>
  )
}

export function SpeakersPage() {
  const speakers = useApp((s) => s.speakers)
  const [takes, setTakes] = useState<TakeMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const load = () => window.yokuyo.takes.list().then((t) => { if (live) { setTakes(t); setError(null) } }, (e: unknown) => live && setError(message(e)))
    void load()
    const off = window.yokuyo.takes.onChange(load)
    return () => { live = false; off() }
  }, [])
  return (
    <main className="page speakers-page" aria-busy={!takes && !error}>
      <h1>Speakers</h1>
      <p className="speakers-intro">A language parent is one speaker whose way of talking you make your own. Follow them here, and Yokuyo compares your voice with theirs in every recording: how high it is, how lively, and how fast.</p>
      {error && <p role="alert" className="is-error">Your takes could not be loaded. {error}</p>}
      {(takes || error) && [...speakers].reverse().map((s) => <SpeakerSection key={s.id} speaker={s} takes={takes ?? []} />)}
      <section aria-labelledby="new-speaker"><h2 id="new-speaker">{speakers.length ? 'Follow someone else' : 'Choose your language parent'}</h2>
        {!speakers.length && <p className="quiet">Someone whose voice you like and could imagine for yourself. Recordings where mostly they speak work best.</p>}
        <NewSpeaker first={!speakers.length} />
      </section>
    </main>
  )
}
