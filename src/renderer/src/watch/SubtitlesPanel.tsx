import { useState } from 'react'
import { Captions, FilePlus2, Minus, PenLine, Plus } from 'lucide-react'
import { NO_SIGNS } from '@shared/defaults'
import type { MediaItem } from '@shared/types'
import { Button, IconButton, Progress, Select } from '@/components/ui'
import { langName } from '@/lib/format'
import { fetchSound } from '@/lib/sound'
import { jobText } from '@/library/Jobs'
import { openJimaku } from '@/jimaku/open'
import { usePart } from '@/lib/parts'
import { useApp } from '@/store/app'
import { pickTrack } from '@/studio/controller'
import { SaveSubtitles } from '@/studio/SaveSubtitles'
import { useWatch, useWatcher } from './context'
import { pickSigns } from './signs'

const over = (stage: string) => ['done', 'error', 'cancelled'].includes(stage)

/** Whisper needs the sound here, which for something on a server is fetched first. */
export function WriteSubtitles({ item }: { item: MediaItem }) {
  const { whisper, jobs, fail, go } = useApp()
  const [busy, setBusy] = useState(false)
  const job = jobs.find((j) => j.mediaId === item.id && (j.kind === 'transcribe' || j.kind === 'jellyfin') && !over(j.stage))
  if (!whisper?.ok) return null
  if (job) return <div className="whisper-work"><p role="status">{jobText(job)}</p><Progress value={job.stage === 'queued' ? 0 : job.progress} label={jobText(job)} /></div>
  if (!whisper.active) return <Button onClick={() => go({ name: 'settings', section: 'whisper' })}><PenLine size={17} aria-hidden />Set up Whisper</Button>
  const write = async () => {
    setBusy(true)
    try {
      await fetchSound(item)
      await window.yokuyo.whisper.transcribe(item.id, 'subtitles')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <Button disabled={busy} onClick={write}><PenLine size={17} aria-hidden />Write subtitles with Whisper</Button>
}

export function FindOnJimaku({ item, disabled, before }: { item: MediaItem; disabled?: boolean; /** closes the menu it is in */ before?: () => void }) {
  return usePart('jimaku') ? <Button disabled={disabled} onClick={() => { before?.(); openJimaku(item.id) }}><Captions size={17} aria-hidden />Find on Jimaku</Button> : null
}

export function SubtitlesPanel({ close }: { close: () => void }) {
  const c = useWatcher()
  const item = useWatch((s) => s.item)!
  const { fail, putItem } = useApp()
  const [busy, setBusy] = useState(false)
  const track = pickTrack(item)
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    try { await f() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const use = (patch: Parameters<typeof window.yokuyo.library.update>[1]) => run(async () => putItem(await window.yokuyo.library.update(item.id, patch)))
  const names = item.subtitles.map((t) => ({ value: t.id, label: t.label || langName(t.lang) }))
  const signs = useWatch((s) => s.signs)
  const want = useApp((s) => s.settings.watchSigns)
  const usable = (signs ?? []).filter((t) => t.signs || want === 'all')
  const offset = track?.offsetMs ?? 0
  return (
    <div className="menu-form">
      {item.subtitles.length > 0 ? (
        <>
          <Select label="Subtitles" value={track?.id ?? ''} disabled={busy} options={[...(track ? [] : [{ value: '', label: 'Choose subtitles' }]), ...names]} onChange={(v) => { if (v) void use({ activeSubtitleId: v }) }} />
          <Select label="Translation" value={item.translationSubtitleId ?? ''} disabled={busy} options={[{ value: '', label: 'None' }, ...names.filter((n) => n.value !== track?.id)]} onChange={(v) => use({ translationSubtitleId: v || undefined })} />
          {usable.length > 0 && <Select label="Signs and songs from" value={pickSigns(item, usable)?.trackId ?? NO_SIGNS} disabled={busy} options={[{ value: NO_SIGNS, label: 'None' }, ...names.filter((n) => usable.some((t) => t.trackId === n.value))]} onChange={(v) => use({ signsSubtitleId: v })} />}
        </>
      ) : <p>There are no subtitles yet.</p>}
      {track && (
        <>
          <h3>Timing</h3>
          <div className="nudge">
            <IconButton label="Lines 100 ms earlier" shortcut="earlier" disabled={busy} onClick={() => run(() => c.nudge(-100))}><Minus size={17} /></IconButton>
            <output>{offset === 0 ? 'As in the file' : `${Math.abs(offset) < 1000 ? `${Math.abs(offset)} ms` : `${(Math.abs(offset) / 1000).toFixed(1)} s`} ${offset > 0 ? 'later' : 'earlier'}`}</output>
            <IconButton label="Lines 100 ms later" shortcut="later" disabled={busy} onClick={() => run(() => c.nudge(100))}><Plus size={17} /></IconButton>
            {offset !== 0 && <Button variant="plain" onClick={() => run(() => c.nudge(-offset))}>Reset</Button>}
          </div>
          <p className="quiet">Far off? Pause where somebody begins to speak.</p>
          <Button disabled={busy} shortcut="beginsHere" tip="Moves all lines so that the nearest one begins here" onClick={() => run(() => c.startsNow())}>The line begins here</Button>
          <SaveSubtitles mediaId={item.id} trackId={track.id} disabled={busy} />
        </>
      )}
      <h3>Add more</h3>
      <FindOnJimaku item={item} disabled={busy} before={close} />
      <Button disabled={busy} onClick={() => run(async () => {
        const paths = await window.yokuyo.dialogs.pickSubtitles()
        if (paths.length) putItem(await window.yokuyo.subtitles.addFiles(item.id, paths))
      })}><FilePlus2 size={17} aria-hidden />Subtitle file</Button>
      <WriteSubtitles item={item} />
    </div>
  )
}
