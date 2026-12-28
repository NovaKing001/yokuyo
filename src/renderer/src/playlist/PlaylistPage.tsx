import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ListPlus, Play, Repeat, X } from 'lucide-react'
import type { TakeMeta } from '@shared/types'
import { Button, IconButton, Segmented, Switch } from '@/components/ui'
import { plural } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { pausesIn } from '@/lib/loop'
import { FINE, listLength, move, sameSpot, weakLines, type Spot, type WeakLine } from '@/lib/playlist'
import { useApp } from '@/store/app'
import { PlaylistRounds } from '@/studio/Controls'
import { PlaylistSession } from './Session'
import { addSpots, changePlaylist, removeSpot, usePlaylist, usePlaylistLines } from './store'

const REACH = 60 * 86_400_000
const WEAK_LINES = 10

/** The line, with the picked words of it standing out. */
export function SpotText({ spot }: { spot: Spot }) {
  const text = spot.cueText.replace(/\s*\n\s*/g, ' ')
  const at = spot.part ? text.indexOf(spot.part.text) : -1
  if (at < 0) return <>{spot.part?.text ?? text}</>
  return <>{text.slice(0, at)}<b>{spot.part!.text}</b>{text.slice(at + spot.part!.text.length)}</>
}

export function PlaylistPage() {
  const { settings: s, set, items, fail, go } = useApp()
  const lines = usePlaylistLines()
  const ready = usePlaylist((p) => p.ready)
  const [which, setWhich] = useLocal<'mine' | 'weak'>('yokuyo.playlist', 'mine')
  const [takes, setTakes] = useState<TakeMeta[] | null>(null)
  const [session, setSession] = useState<{ spots: Spot[]; from: number; n: number } | null>(null)
  useEffect(() => { window.yokuyo.takes.list({ since: Date.now() - REACH }).then(setTakes, fail) }, [fail])
  const weak = useMemo(() => weakLines(takes ?? [], items, WEAK_LINES), [takes, items])
  const list: (Spot | WeakLine)[] = which === 'mine' ? lines : weak
  const here = (spot: Spot) => items.find((i) => i.id === spot.mediaId && !i.missing)
  const usable = list.filter(here)
  const start = (spot?: Spot) => setSession({ spots: usable, from: spot ? usable.indexOf(spot) : 0, n: Date.now() })

  if (session) return <PlaylistSession key={session.n} spots={session.spots} from={session.from} onClose={() => setSession(null)} />
  const minutes = Math.max(1, Math.round(listLength(usable, s.playlistRounds, pausesIn(s, s.playlistRounds) / s.playlistRounds, s.playbackRate) / 60))
  const waiting = which === 'mine' ? !ready : !takes
  return (
    <main className="page playlist-page">
      <h1>Loop playlist</h1>
      <p className="page-lead">Loops one line after the other without a click in between, so you can keep shadowing. {s.loopHide ? 'You see your pitch in two rounds out of three' : 'You see your pitch the whole time'}, and nothing is graded.</p>
      <div className="playlist-which">
        <Segmented label="Which lines" value={which} onChange={setWhich} options={[{ value: 'mine', label: 'My lines' }, { value: 'weak', label: 'Lowest scores' }]} />
        {which === 'weak' && weak.length > 0 && <Button variant="plain" disabled={weak.every((w) => lines.some((l) => sameSpot(l, w)))} onClick={() => addSpots(weak).catch(fail)}><ListPlus size={17} aria-hidden />Add all to my lines</Button>}
      </div>
      {waiting ? <p className="quiet playlist-none" role="status">Loading the lines</p> : !list.length ? (
        <div className="playlist-none">
          <h2>{which === 'mine' ? 'No lines yet' : takes!.length ? 'No weak lines' : 'No scores yet'}</h2>
          <p>{which === 'mine' ? <>Open a recording and press <ListPlus size={17} className="inline-icon" aria-label="Add to the loop playlist" /> next to a line, or next to words you picked. Lines from different recordings can be in the same list.</>
            : takes!.length ? `Every line you said in the last two months scores ${FINE} or more.` : 'Practice a few lines with “Listen, then repeat” first. The ones you score lowest on show up here.'}</p>
          <Button variant="solid" onClick={() => go({ name: 'library' })}>Go to the library</Button>
        </div>
      ) : (
        <>
          <div className="playlist-start">
            <Button variant="voice" className="main-btn" data-autofocus disabled={!usable.length} onClick={() => start()}><Repeat size={19} aria-hidden />Loop {plural(usable.length, 'line')}</Button>
            <span className="quiet">About {plural(minutes, 'minute')}{s.playlistRepeat ? ' each time through' : ''}</span>
          </div>
          <div className="playlist-options">
            <PlaylistRounds />
            <Switch label="Start over at the end" hint="Until you stop it" checked={s.playlistRepeat} onChange={(v) => set({ playlistRepeat: v })} />
          </div>
          <ol className="playlist">
            {list.map((spot, i) => {
              const item = here(spot)
              const inside = lines.some((l) => sameSpot(l, spot))
              return (
                <li key={`${spot.mediaId}/${spot.cueId}/${spot.part?.range.from}-${spot.part?.range.to}`} className={item ? '' : 'is-gone'}>
                  <IconButton label="Start here" disabled={!item} onClick={() => start(spot)}><Play size={17} fill="currentColor" strokeWidth={0} /></IconButton>
                  <span className="playlist-line"><span lang="ja"><SpotText spot={spot} /></span><small className="quiet" lang="ja">{item?.title ?? 'This recording is no longer in your library'}</small></span>
                  {'score' in spot ? (
                    <>
                      <span className="playlist-score" aria-label={`Score ${Math.round(spot.score)}`}>{Math.round(spot.score)}</span>
                      <IconButton label={inside ? 'Take it out of my lines' : 'Add to my lines'} pressed={inside} onClick={() => (inside ? removeSpot(spot) : addSpots([spot])).catch(fail)}>{inside ? <X size={18} /> : <ListPlus size={18} />}</IconButton>
                    </>
                  ) : (
                    <>
                      <IconButton label="Move up" disabled={i === 0} onClick={() => changePlaylist((all) => move(all, i, i - 1)).catch(fail)}><ArrowUp size={17} /></IconButton>
                      <IconButton label="Move down" disabled={i === list.length - 1} onClick={() => changePlaylist((all) => move(all, i, i + 1)).catch(fail)}><ArrowDown size={17} /></IconButton>
                      <IconButton label="Take it out" onClick={() => removeSpot(spot).catch(fail)}><X size={18} /></IconButton>
                    </>
                  )}
                </li>
              )
            })}
          </ol>
          <p className="quiet playlist-more">The pause between rounds, “Fade the original out”, “Start slow” and “Hide the graph in some rounds” work here as they do in Loop. <Button variant="plain" onClick={() => go({ name: 'settings', section: 'practice' })}>Change them</Button></p>
        </>
      )}
    </main>
  )
}
