import { useState } from 'react'
import { Captions, FilePlus2, Minus, Plus, ScanText, Scissors, Trash2 } from 'lucide-react'
import type { RemoteSubtitle, SubtitleTrack } from '@shared/types'
import { Button, Dialog, IconButton, Progress, Select } from '@/components/ui'
import { SubtitleChoices } from '@/library/LinkSheet'
import { langName } from '@/lib/format'
import { preselectSubtitles, subKey } from '@/lib/youtube'
import { openJimaku } from '@/jimaku/open'
import { usePart } from '@/lib/parts'
import { useApp } from '@/store/app'
import { SaveSubtitles } from './SaveSubtitles'
import { WhisperTools } from './WhisperTools'
import { useController, useStudio } from './context'
import { pickTrack } from './controller'

const ORIGIN: Record<SubtitleTrack['origin'], string> = { youtube: 'from YouTube', 'youtube-auto': 'YouTube, automatic', local: 'from a file', whisper: 'written by Whisper', generated: 'made in Yokuyo', sample: 'starter lesson', voice: 'typed by you', asbplayer: 'from asbplayer', jellyfin: 'from Jellyfin', jimaku: 'from Jimaku' }
const name = (t: SubtitleTrack) => (t.origin === 'jimaku' && t.label.includes('Jimaku') ? t.label : `${t.label || langName(t.lang)} (${ORIGIN[t.origin]})`)

export function SubtitlesDialog({ onClose }: { onClose: () => void }) {
  const c = useController()
  const item = useStudio((s) => s.item)!
  const cues = useStudio((s) => s.cues)
  const analyzing = useStudio((s) => s.analysis.status === 'running')
  const fail = useApp((s) => s.fail)
  const toast = useApp((s) => s.toast)
  const [busy, setBusy] = useState<string | null>(null)
  const [offer, setOffer] = useState<RemoteSubtitle[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const track = pickTrack(item)
  const translation = item.subtitles.find((s) => s.id === item.translationSubtitleId)
  const run = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what)
    try { await f() } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const jimaku = usePart('jimaku')
  const phrasing = useApp((s) => (s.phrasing?.mediaId === item.id ? s.phrasing : null))
  const offset = track?.offsetMs ?? 0
  return (
    <Dialog title="Subtitles" onClose={onClose} className="subs-dialog">
      {item.subtitles.length > 0 ? (
        <>
          <div className="sub-pick">
            <Select label="Practice with" value={track?.id ?? ''} disabled={!!busy} options={[...(track ? [] : [{ value: '', label: 'Choose subtitles' }]), ...item.subtitles.map((t) => ({ value: t.id, label: name(t) }))]} onChange={(v) => { if (v) void run('use', () => c.useTrack(v)) }} />
            {track && <IconButton label="Remove these subtitles" disabled={!!busy} onClick={() => run('remove', () => c.removeTrack(track.id))}><Trash2 size={17} /></IconButton>}
          </div>
          {!track && <p className="quiet">None of these are in Japanese. Whisper can write down the Japanese it hears, below.</p>}
          <Select label="Show as translation" value={translation?.id ?? ''} disabled={!!busy} options={[{ value: '', label: 'None' }, ...item.subtitles.filter((t) => t.id !== track?.id).map((t) => ({ value: t.id, label: name(t) }))]} onChange={(v) => run('use', () => c.useTranslation(v))} />
          {track && (
            <div className="nudge">
              <span className="field-label">Timing</span>
              <IconButton label="Lines 100 ms earlier" disabled={!!busy} onClick={() => run('nudge', () => c.nudge(-100))}><Minus size={17} /></IconButton>
              <output>{offset === 0 ? 'As in the file' : `${Math.abs(offset)} ms ${offset > 0 ? 'later' : 'earlier'}`}</output>
              <IconButton label="Lines 100 ms later" disabled={!!busy} onClick={() => run('nudge', () => c.nudge(100))}><Plus size={17} /></IconButton>
              {offset !== 0 && <Button variant="plain" onClick={() => run('nudge', () => c.nudge(-offset))}>Reset</Button>}
            </div>
          )}
          {track?.lang.startsWith('ja') && track.origin !== 'voice' && cues.some((x) => x.text.trim()) && (phrasing ? (
            <div className="whisper-work">
              <p role="status">Finding the phrases</p>
              <Progress value={phrasing.progress} label="Finding the phrases" />
            </div>
          ) : (
            <div className="sub-phrases">
              <Button disabled={!!busy} onClick={() => run('phrase', () => c.phraseLines())}><Scissors size={17} aria-hidden />Cut into natural phrases</Button>
              <p className="quiet">For lines that are too long or break in the middle of a phrase. These subtitles stay as they are.</p>
            </div>
          ))}
          {track && cues.some((x) => x.text.trim()) && (
            <div className="sub-phrases">
              <SaveSubtitles mediaId={item.id} trackId={track.id} disabled={!!busy} />
              <p className="quiet">Has the lines and timing as you see them here, with your changes. The original file isn’t changed.</p>
            </div>
          )}
        </>
      ) : <p>This {item.kind === 'video' ? 'video' : 'recording'} has no subtitles yet.</p>}

      <div className="sub-add">
        <h3>Add more</h3>
        <div className="row">
          <Button disabled={!!busy} onClick={() => run('file', () => c.addSubtitleFiles())}><FilePlus2 size={17} aria-hidden />Subtitle file</Button>
          {jimaku && item.source.type !== 'voice' && item.source.type !== 'asbplayer' && <Button disabled={!!busy} onClick={() => { onClose(); openJimaku(item.id) }}><Captions size={17} aria-hidden />Find on Jimaku</Button>}
          {item.source.type === 'youtube' && !offer && (
            <Button disabled={!!busy} onClick={() => run('probe', async () => {
              if (item.source.type !== 'youtube') return
              const p = await window.yokuyo.youtube.probe(item.source.url)
              setOffer(p.subtitles)
              setChosen(new Set(preselectSubtitles(p.subtitles).map(subKey)))
            })}>{busy === 'probe' ? 'Looking on YouTube' : 'From YouTube'}</Button>
          )}
          <Button disabled={!!busy} onClick={() => run('phrases', async () => { onClose(); await c.findPhrases() })}><ScanText size={17} aria-hidden />{busy === 'phrases' ? (analyzing ? 'Still listening' : 'Finding phrases') : 'Find phrases by pauses'}</Button>
        </div>
        {busy && busy !== 'nudge' && busy !== 'use' && busy !== 'phrase' && <Progress label="Working" />}
        {offer && (
          <>
            <SubtitleChoices subs={offer} chosen={chosen} onToggle={(k) => { const n = new Set(chosen); if (!n.delete(k)) n.add(k); setChosen(n) }} />
            {offer.length > 0 && <Button variant="solid" disabled={!chosen.size || !!busy} onClick={() => run('fetch', async () => {
              const next = await window.yokuyo.youtube.fetchSubtitles(item.id, offer.filter((s) => chosen.has(subKey(s))).map(({ lang, auto }) => ({ lang, auto })))
              useApp.getState().putItem(next)
              setOffer(null)
              toast('Subtitles added', 'good')
            })}>{busy === 'fetch' ? 'Fetching' : 'Fetch subtitles'}</Button>}
          </>
        )}
        <WhisperTools onLeave={onClose} />
        {!cues.length && <p className="quiet">You can also drop a .srt, .vtt or .ass file on the window.</p>}
      </div>
    </Dialog>
  )
}
