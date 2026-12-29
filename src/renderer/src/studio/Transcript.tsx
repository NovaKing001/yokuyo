import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { Cue } from '@shared/types'
import { clock, gradeFor, isGreat } from '@/lib/format'
import { IconButton } from '@/components/ui'
import { reducedMotion } from '@/lib/theme'
import { WhisperWrite } from './WhisperTools'
import { useApp } from '@/store/app'
import { KnownLine } from '@/known/KnownLine'
import { useController, useStudio } from './context'
import { pickTrack } from './controller'

const Row = memo(function Row({ cue, index, top, current, hidden, best, onPick, onHeight }: {
  cue: Cue; index: number; top: number; current: boolean; hidden: boolean; best?: number; onPick: (i: number) => void; onHeight: (cue: Cue, h: number) => void
}) {
  const ref = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => onHeight(cue, el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [cue, onHeight])
  return (
    <li ref={ref} className="cue" style={{ transform: `translateY(${top}px)` }}>
      <button type="button" aria-current={current || undefined} onClick={() => onPick(index)}>
        <span className="time">{clock(cue.start)}</span>
        {hidden ? <span className="cue-text is-secret">Line {index + 1}</span> : <span className="cue-text" lang="ja" data-scan="shift" data-scan-cue={cue.id}>{cue.text.trim() ? <KnownLine cue={cue} near /> : `Phrase ${index + 1}`}</span>}
        {best !== undefined && <span className={`cue-best ${isGreat(best) ? 'is-great' : ''}`} aria-label={`Best ${Math.round(best)}`}>{gradeFor(best)}<small>{Math.round(best)}</small></span>}
      </button>
    </li>
  )
})

/** Only the rows on screen exist, so a three-hour transcript scrolls like a short one. */
export function Transcript({ lyrics }: { lyrics: boolean }) {
  const c = useController()
  const cues = useStudio((s) => s.cues)
  const index = useStudio((s) => s.index)
  const best = useStudio((s) => s.best)
  useStudio((s) => s.seen)
  useApp((s) => s.settings.hideText)
  const state = useStudio((s) => s.cuesState)
  const analysis = useStudio((s) => s.analysis)
  const item = useStudio((s) => s.item)
  const [query, setQuery] = useState('')
  const finding = useStudio((s) => s.finding)
  const [scroll, setScroll] = useState(0)
  const [view, setView] = useState(400)
  const box = useRef<HTMLDivElement>(null)
  const heights = useRef(new WeakMap<Cue, number>())
  const [measured, setMeasured] = useState(0)
  const touched = useRef(-Infinity)
  const guess = lyrics ? 56 : 44

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = cues.map((_, i) => i)
    return q ? all.filter((i) => cues[i].text.toLowerCase().includes(q)) : all
  }, [cues, query])
  const offsets = useMemo(() => {
    const out = new Float64Array(list.length + 1)
    for (let k = 0; k < list.length; k++) out[k + 1] = out[k] + (heights.current.get(cues[list[k]]) ?? guess)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, cues, measured, guess])
  const pending = useRef(0)
  const onHeight = useCallback((cue: Cue, h: number) => {
    if (!h || heights.current.get(cue) === h) return
    heights.current.set(cue, h)
    pending.current ||= requestAnimationFrame(() => { pending.current = 0; setMeasured((n) => n + 1) })
  }, [])
  const onPick = useCallback((i: number) => { touched.current = -Infinity; void c.select(i) }, [c])

  useEffect(() => {
    if (!box.current) return
    const el = box.current
    const ro = new ResizeObserver(() => setView(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [state])

  const centred = useRef(false)
  useEffect(() => {
    const el = box.current
    const k = query ? -1 : index
    if (!el || k < 0 || !cues.length || performance.now() - touched.current < 4000) return
    const top = offsets[k] - (el.clientHeight - (offsets[k + 1] - offsets[k])) / 2
    if (Math.abs(el.scrollTop - top) < 2) return
    const far = Math.abs(el.scrollTop - top) > el.clientHeight * 1.5
    el.scrollTo({ top, behavior: !centred.current || far || reducedMotion() ? 'auto' : 'smooth' })
    centred.current = true
  }, [index, offsets, view, cues, query])

  if (state === 'loading') return <div className="transcript transcript-empty"><p className="quiet" role="status">Loading the lines</p></div>
  if (state !== 'ready') {
    const foreign = item && !pickTrack(item) && item.subtitles.length > 0
    return (
      <div className="transcript transcript-empty">
        <h2>{foreign ? 'No Japanese subtitles yet' : 'No subtitles yet'}</h2>
        <p>Whisper can write down the Japanese it hears. Or let Yokuyo cut the sound into phrases at the pauses, and write down what you hear yourself: open Subtitles at the top.</p>
        <WhisperWrite />
        {finding ? <p className="quiet" role="status">{analysis.status === 'running' ? `Still listening, ${Math.round(analysis.fraction * 100)}%` : 'Looking for the pauses'}</p>
          : <p className="quiet">Got a subtitle file? Drop it on this window.</p>}
      </div>
    )
  }

  let first = 0
  while (first < list.length && offsets[first + 1] < scroll - 200) first++
  let last = first
  while (last < list.length && offsets[last] < scroll + view + 200) last++
  return (
    <section className={`transcript ${lyrics ? 'is-lyrics' : ''}`} aria-label="Lines">
      <div className="transcript-search">
        <label className="search"><Search size={15} aria-hidden /><span className="sr-only">Search the lines</span>
          <input type="search" value={query} placeholder={`Search ${cues.length.toLocaleString()} lines`} onChange={(e) => setQuery(e.target.value)} /></label>
        {query && <IconButton label="Clear search" onClick={() => setQuery('')}><X size={16} /></IconButton>}
      </div>
      <div className="transcript-scroll" ref={box} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        onWheel={() => { touched.current = performance.now() }} onPointerDown={() => { touched.current = performance.now() }}>
        {list.length ? (
          <ol style={{ height: offsets[list.length] }}>
            {list.slice(first, last).map((i, k) => (
              <Row key={cues[i].id} cue={cues[i]} index={i} top={offsets[first + k]} current={i === index} hidden={c.hidden(cues[i])} best={best.get(cues[i].id)} onPick={onPick} onHeight={onHeight} />
            ))}
          </ol>
        ) : <p className="quiet transcript-none">No line contains “{query}”.</p>}
      </div>
    </section>
  )
}
