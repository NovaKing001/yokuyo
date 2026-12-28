import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Repeat, Square } from 'lucide-react'
import { Button, IconButton } from '@/components/ui'
import { useAwake } from '@/lib/engine'
import { plural } from '@/lib/format'
import { cueOf, rangeOf, stepIn, type Spot } from '@/lib/playlist'
import { useShortcuts } from '@/lib/shortcuts'
import { useApp } from '@/store/app'
import { StudioContext, useController, useStudio } from '@/studio/context'
import { StudioController } from '@/studio/controller'
import { MicControl, Speed, Volume, stepRate, stepVolume, toggleMute } from '@/studio/Controls'
import { Lyric } from '@/studio/Lyric'
import { PitchStage } from '@/studio/PitchStage'
import { SpotText } from './PlaylistPage'

/** Time to read the next line before it is heard, in ms. */
const LOOK = 900
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Totals { rounds: number; lines: Set<Spot>; gone: Set<Spot> }
/** `turn` goes up with every line that comes on, so that a list of one line can start over too. */
interface Place { at: number; turn: number }

export function PlaylistSession({ spots, from, onClose }: { spots: Spot[]; from: number; onClose: () => void }) {
  useAwake()
  const repeat = useApp((s) => s.settings.playlistRepeat)
  const [place, setPlace] = useState<Place>({ at: from, turn: 0 })
  const [going, setGoing] = useState(true)
  const [over, setOver] = useState(false)
  const totals = useRef<Totals>({ rounds: 0, lines: new Set(), gone: new Set() })
  const spot = spots[place.at]

  const step = useCallback((by: 1 | -1) => {
    const next = stepIn(place.at, by, spots.length, useApp.getState().settings.playlistRepeat)
    if (next !== null) setPlace({ at: next, turn: place.turn + 1 })
    return next !== null
  }, [place, spots.length])
  const onDone = useCallback((how: 'done' | 'gone', rounds: number) => {
    const t = totals.current
    t.rounds += rounds
    if (how === 'gone') t.gone.add(spot)
    else { t.lines.add(spot); t.gone.delete(spot) }
    // With nothing left to play, starting over would never end.
    if (t.gone.size >= spots.length || !step(1)) setOver(true)
  }, [spot, spots.length, step])

  if (over) return <End totals={totals.current} onAgain={() => { totals.current = { rounds: 0, lines: new Set(), gone: new Set() }; setPlace({ at: 0, turn: place.turn + 1 }); setGoing(true); setOver(false) }} onClose={onClose} />
  return (
    <Recording key={spot.mediaId} mediaId={spot.mediaId} at={spot.cueStart}>
      <Line spot={spot} next={spots[stepIn(place.at, 1, spots.length, repeat) ?? -1]} place={place} of={spots.length} repeat={repeat} going={going} setGoing={setGoing} step={step} onDone={onDone} onClose={onClose} />
    </Recording>
  )
}

/** One player for as long as the lines come from the same recording. */
function Recording({ mediaId, at, children }: { mediaId: string; at: number; children: React.ReactNode }) {
  const [c, setC] = useState<StudioController | null>(null)
  useEffect(() => {
    const made = new StudioController(mediaId, at, { plain: true, rounds: () => useApp.getState().settings.playlistRounds })
    void made.open()
    setC(made)
    return () => made.dispose()
  }, [mediaId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <main className="playlist-session" aria-busy="true" />
  return <StudioContext.Provider value={c}>{children}</StudioContext.Provider>
}

interface LineProps {
  spot: Spot; next?: Spot; place: Place; of: number; repeat: boolean
  going: boolean; setGoing: (v: boolean) => void; step: (by: 1 | -1) => boolean; onDone: (how: 'done' | 'gone', rounds: number) => void; onClose: () => void
}
function Line({ spot, next, place, of, repeat, going, setGoing, step, onDone, onClose }: LineProps) {
  const c = useController()
  const go = useApp((s) => s.go)
  const phase = useStudio((s) => s.phase)
  const done = useRef(onDone)
  done.current = onDone

  // Brings up the line and loops it. It is given up as soon as another one comes, or the learner stops.
  useEffect(() => {
    if (!going) return
    let left = false
    const loop = async (): Promise<['done' | 'gone' | 'stopped', number]> => {
      while (!left && c.s.cuesState === 'loading' && !c.s.loadError) await wait(30)
      if (left) return ['stopped', 0]
      const index = c.s.loadError || c.s.cuesState !== 'ready' ? -1 : cueOf(spot, c.s.cues)
      if (index < 0) return ['gone', 0]
      c.pickWords(null)
      await c.select(index)
      if (left) return ['stopped', 0]
      const shown = performance.now()
      if (spot.part) {
        for (let tries = 0; !left && !c.wholeLine()?.text && tries < 300; tries++) await wait(30)
        const text = c.wholeLine()?.text
        const range = text && rangeOf(text, spot.part)
        if (left) return ['stopped', 0]
        if (!range) return ['gone', 0]
        c.pickWords(range)
      }
      // The first line was chosen a moment ago; the others come up by themselves.
      if (place.turn) await wait(Math.max(0, LOOK - (performance.now() - shown)))
      return left ? ['stopped', 0] : c.startLoop()
    }
    loop().catch((e: unknown): ['gone', number] => { if (!left) useApp.getState().fail(e); return ['gone', 0] }).then(([how, rounds]) => {
      if (left) return
      if (how === 'stopped') setGoing(false)
      else done.current(how, rounds)
    })
    return () => { left = true; c.cancel() }
  }, [c, spot, place, going, setGoing])

  const toggle = () => setGoing(!going)
  useShortcuts('playlist', {
    main: toggle, play: toggle, stop: () => (going ? setGoing(false) : onClose()), back: () => step(-1), forward: () => step(1),
    louder: () => stepVolume(1), quieter: () => stepVolume(-1), mute: toggleMute, slower: () => stepRate(-1), faster: () => stepRate(1),
  })
  return (
    <main className="playlist-session">
      <header className="round-head">
        <IconButton label="Back to the playlist" onClick={onClose}><ArrowLeft size={20} /></IconButton>
        <h1>Line {place.at + 1} of {of}</h1>
        <Button variant="plain" onClick={() => go({ name: 'studio', mediaId: spot.mediaId, at: spot.cueStart })}>Open in the studio</Button>
      </header>
      <section className="studio-stage" aria-label="Stage">
        <div className="stage-head"><Lyric /></div>
        <PitchStage view="curve" setView={() => {}} fixed />
      </section>
      <p className="playlist-next">{next && <><span className="quiet">Next</span><span lang="ja"><SpotText spot={next} /></span></>}</p>
      <div className="transport">
        <div className="transport-side">
          <IconButton label="Previous line" shortcut="back" disabled={!repeat && place.at === 0} onClick={() => step(-1)}><ChevronLeft size={22} /></IconButton>
          <IconButton label="Next line" shortcut="forward" disabled={!next} onClick={() => step(1)}><ChevronRight size={22} /></IconButton>
          <Speed />
        </div>
        <div className="transport-main">
          <Button variant="voice" className="main-btn" shortcut="main" tip={going ? 'Stop' : 'Go on'} onClick={toggle}>{going ? <Square size={17} fill="currentColor" aria-hidden /> : <Repeat size={19} aria-hidden />}{going ? (phase === 'loop' ? 'Stop' : 'Get ready') : 'Go on'}</Button>
        </div>
        <div className="transport-side transport-right"><Volume /><MicControl /></div>
      </div>
    </main>
  )
}

function End({ totals: { rounds, lines, gone }, onAgain, onClose }: { totals: Totals; onAgain: () => void; onClose: () => void }) {
  useShortcuts('playlist', { stop: onClose, main: () => (lines.size ? onAgain() : false) })
  return (
    <main className="page">
      <h1>Loop playlist</h1>
      <section className="round-end">
        {lines.size > 0 ? <p className="round-total"><b>{plural(rounds, 'round')}</b> of {plural(lines.size, 'line')}</p> : <p>None of these lines could be played.</p>}
        {gone.size > 0 && (
          <div>
            <p>{gone.size === 1 ? 'This line was left out, because it is no longer in the subtitles or its sound can’t be played:' : 'These lines were left out, because they are no longer in the subtitles or their sound can’t be played:'}</p>
            <ul className="playlist-gone" lang="ja">{[...gone].map((s) => <li key={`${s.mediaId}/${s.cueId}/${s.part?.text}`}>{s.part?.text ?? s.cueText}</li>)}</ul>
          </div>
        )}
        <div className="row">
          <Button variant="solid" data-autofocus onClick={onClose}>Done</Button>
          {lines.size > 0 && <Button shortcut="main" tip="From the first line" onClick={onAgain}><Repeat size={17} aria-hidden />Loop them again</Button>}
        </div>
      </section>
    </main>
  )
}
