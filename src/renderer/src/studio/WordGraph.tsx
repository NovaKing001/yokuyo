import { useEffect, useMemo, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent } from 'react'
import { clamp } from '@/lib/geometry'
import { useSize } from '@/lib/hooks'
import { plural } from '@/lib/format'
import { describeDelta, describeMora, graphScale, inRange, medianDeltas, originalHeights, pickMorae, placeMorae, segments, signed, wholeTakes, wordsOf, yourHeights } from '@/lib/wordgraph'
import type { Delta, GraphWord } from '@/lib/wordgraph'
import { useController, useStudio } from './context'
import type { LineData } from './controller'
import { useWordPicking } from './WordPick'

export type TakesShown = 'last' | 'all'

/** The learner's side of the graph: the take on screen, the last saved one, or the middle of all of them. */
export function useYours(line: LineData | null, shown: TakesShown) {
  const history = useStudio((s) => s.history)
  const take = useStudio((s) => (s.phase === 'result' && s.take && !s.take.result.problem ? s.take : null))
  return useMemo(() => {
    const n = line?.kana.length ?? 0
    const saved = line ? wholeTakes(history, line.cue.id, line.kana) : []
    if (!line?.text) return { deltas: [] as Delta[], own: [] as Delta[], verdicts: null, count: 0, live: false }
    if (shown === 'all' && saved.length) return { deltas: medianDeltas(saved, n), own: [], verdicts: null, count: saved.length, live: false }
    if (take && take.cue.id === line.cue.id) {
      const verdicts = placeMorae(take.result.morae, take.part ? pickMorae(line.text, take.part)?.from ?? 0 : 0, n)
      // Picked words are centred on their own pitch, the graph on the whole line's.
      const first = take.part ? pickMorae(line.text, take.part)?.from ?? 0 : 0
      const shift = (line.heights[first] ?? 0) - (take.line.heights[0] ?? 0)
      return { deltas: verdicts.map((m) => m?.deltaSt), own: verdicts.map((m) => (m?.ownSt === undefined ? undefined : m.ownSt + shift)), verdicts, count: saved.length, live: true }
    }
    return { deltas: medianDeltas(saved.slice(0, 1), n), own: saved[0]?.morae.map((m) => m.ownSt) ?? [], verdicts: null, count: saved.length, live: false }
  }, [history, take, line, shown])
}

const AXIS = 42
const TOP = 34
const GAP = 8

/** The line kana by kana: how high the original is on each one, and how high you are. */
export function WordGraph({ line, shown }: { line: LineData; shown: TakesShown }) {
  const c = useController()
  const { pick, word } = useWordPicking()
  const [box, { width, height }] = useSize<HTMLDivElement>()
  const scroller = useRef<HTMLDivElement>(null)
  const labels = useRef<(HTMLSpanElement | null)[]>([])
  const [scrolled, setScrolled] = useState(0)
  const [at, setAt] = useState<{ kana: number } | { word: GraphWord } | null>(null)
  const { deltas, own, verdicts, count, live } = useYours(line, shown)
  const words = useMemo(() => (line.text ? wordsOf(line.text) : []), [line.text])
  const original = useMemo(() => (line.voiced ? originalHeights(line.points, line.timings, line.heights) : line.kana.map(() => null)), [line])
  const yours = useMemo(() => yourHeights(original, deltas, own), [original, deltas, own])
  const all = shown === 'all' && !live
  const has = deltas.some((d) => d !== undefined)

  // きょ needs more room than き; a long line scrolls once its kana would get too small to read.
  const n = line.kana.length
  const ems = line.kana.map((k) => ([...k].length > 1 ? 1.55 : 1))
  const total = ems.reduce((a, b) => a + b, 0)
  const free = width - AXIS - 16 - GAP * Math.max(0, words.length - 1)
  const em = clamp(free / Math.max(1, total), 25, 118)
  const font = clamp(em * 0.62, 17, 27)
  const x: number[] = []
  const spans = new Map<number, { left: number; width: number }>()
  let edge = 0
  for (const w of words) {
    const left = edge
    for (let i = w.from; i < w.from + w.count; i++) { x[i] = edge + (ems[i] * em) / 2; edge += ems[i] * em }
    spans.set(w.token, { left, width: edge - left })
    edge += GAP
  }
  const content = Math.max(0, edge - GAP)
  const row = font * 1.75
  const scrolls = content > width - AXIS - 15
  const plot = Math.max(40, height - TOP - row - (scrolls ? 10 : 0)) // the scrollbar takes its share
  const scale = useMemo(() => graphScale([original, yours], plot), [original, yours, plot])
  const y = (st: number) => TOP + plot - 8 - ((st - scale.lo) / (scale.hi - scale.lo)) * (plot - 16)
  const path = (v: (number | null)[]) => segments(v).filter((s) => s.length > 1).map((s) => s.map((i, k) => `${k ? 'L' : 'M'}${x[i].toFixed(1)} ${y(v[i]!).toFixed(1)}`).join('')).join('')

  // The kana being spoken lights up while either voice plays.
  useEffect(() => {
    let raf = 0
    const paint = () => {
      raf = 0
      const head = c.s.playing || c.s.hearing ? c.playhead() : null
      labels.current.forEach((el, i) => {
        const t = line.timings[i]
        const now = head !== null && !!t && head >= t.start && head < t.end
        el?.classList.toggle('is-now', now)
        // A long line moves along with the voice.
        const s = scroller.current
        if (now && el && s && s.scrollWidth > s.clientWidth + 1) {
          const gap = el.getBoundingClientRect().left - s.getBoundingClientRect().left
          if (gap < 20 || gap > s.clientWidth * 0.75) s.scrollLeft += gap - s.clientWidth * 0.25
        }
      })
      if (c.animating()) raf = requestAnimationFrame(paint)
    }
    const kick = () => { raf ||= requestAnimationFrame(paint) }
    kick()
    const off = c.store.subscribe(kick)
    return () => { cancelAnimationFrame(raf); off() }
  }, [c, line])

  useEffect(() => {
    const el = scroller.current
    if (!el || !scrolls) return
    const wheel = (e: WheelEvent) => { if (!e.deltaX && e.deltaY) { el.scrollLeft += e.deltaY; e.preventDefault() } }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [scrolls])

  const say = (i: number) => (verdicts?.[i] ? describeMora(line.kana[i], verdicts[i])
    : !has ? (original[i] === null ? describeDelta(null, undefined, false) : 'The original') : live ? 'Not in this take' : describeDelta(original[i], deltas[i], all))
  const numbers = (i: number) => [original[i] !== null && `original ${signed(original[i])}`, yours[i] !== null && `you ${signed(yours[i])}`].filter(Boolean).join(', ')
  const hover = (w: GraphWord) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left + spans.get(w.token)!.left
    let i = w.from
    while (i < w.from + w.count - 1 && px > (x[i] + x[i + 1]) / 2) i++
    if (!at || !('kana' in at) || at.kana !== i) setAt({ kana: i })
  }
  const focus = (w: GraphWord) => (e: FocusEvent<HTMLElement>) => { if (e.currentTarget.matches(':focus-visible')) setAt({ word: w }) }

  const shownKana = at && 'kana' in at && at.kana < n ? at.kana : null
  const note = (() => {
    if (!at || !width) return null
    const list = shownKana !== null ? [shownKana] : 'word' in at ? Array.from({ length: at.word.count }, (_, k) => at.word.from + k).filter((i) => i < n) : []
    if (!list.length) return null
    const middle = AXIS + (x[list[0]] + x[list[list.length - 1]]) / 2 - scrolled
    const ys = list.flatMap((i) => [original[i], yours[i]]).filter((v): v is number => v !== null).map(y)
    const above = !ys.length || Math.min(...ys) > TOP + 48
    return { list, left: clamp(middle, 130, Math.max(130, width - 130)), above, top: !ys.length ? TOP + plot / 2 : above ? Math.min(...ys) - 14 : Math.max(...ys) + 14 }
  })()

  return (
    <div className="wgraph" ref={box}>
      <div className="wgraph-legend">
        <span><svg width="30" height="14" aria-hidden><path className="wg-line-original" d="M2 7H28" /><circle className="wg-original" cx="15" cy="7" r="5.5" /></svg>Original</span>
        {has && <span><svg width="30" height="14" aria-hidden><path className="wg-line-yours" d="M2 7H28" /><path className="wg-yours" d={gem(15, 7)} /></svg>{all ? `You, middle of ${plural(count, 'take')}` : live ? 'You, this take' : 'You, last take'}</span>}
        {!has && <span className="wgraph-empty">Practise this line and your own voice appears next to it</span>}
      </div>
      <div className="wgraph-axis" aria-hidden style={{ width: AXIS }}>
        {height > 0 && scale.ticks.map((t) => <span key={t} style={{ top: y(t) }}>{t < 0 ? `−${-t}` : t}</span>)}
      </div>
      {height > 0 && <svg className="wgraph-grid" aria-hidden width={width} height={height}>{scale.ticks.map((t) => <line key={t} x1={AXIS} x2={width} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} className={t === 0 ? 'is-zero' : ''} />)}</svg>}
      <div className="wgraph-scroll" ref={scroller} style={{ left: AXIS, right: scrolls ? 0 : 16 }} onPointerLeave={() => setAt(null)} onScroll={(e) => { setScrolled(e.currentTarget.scrollLeft); if (shownKana !== null) setAt(null) }}>
        <div className="wgraph-line" role="group" aria-label="Words of this line, with the pitch of each kana" style={{ width: content }}>
          {words.map((w) => (
            <button key={w.token} {...word(w.token)} className={`wgraph-word ${inRange(pick, w.token) ? 'is-picked' : ''}`} style={spans.get(w.token)}
              aria-label={`${w.text}: ${Array.from({ length: w.count }, (_, k) => `${line.kana[w.from + k]} ${say(w.from + k)}`).join('; ')}`}
              onPointerMove={hover(w)} onFocus={focus(w)} onBlur={() => setAt(null)}>
              <span className="wgraph-kana" lang="ja" style={{ height: row, fontSize: font }}>
                {line.kana.slice(w.from, w.from + w.count).map((k, j) => <span key={j} ref={(el) => { labels.current[w.from + j] = el }} className={original[w.from + j] === null ? 'is-flat' : ''} style={{ width: ems[w.from + j] * em }}>{k}</span>)}
              </span>
            </button>
          ))}
          {height > 0 && (
            <svg className="wgraph-plot" aria-hidden width={content} height={height}>
              {shownKana !== null && <line className="wg-cross" x1={x[shownKana]} x2={x[shownKana]} y1={TOP} y2={TOP + plot} />}
              <path className="wg-line-original" d={path(original)} />
              {has && <path className="wg-line-yours" d={path(yours)} />}
              {original.map((v, i) => v !== null && <circle key={i} className="wg-original" cx={x[i]} cy={y(v)} r={shownKana === i ? 8 : 6.5} />)}
              {yours.map((v, i) => v !== null && <path key={i} className="wg-yours" d={gem(x[i], y(v), shownKana === i ? 7.5 : 6)} />)}
            </svg>
          )}
        </div>
      </div>
      {note && (
        <div className={`mora-note wgraph-note ${note.above ? 'is-above' : ''}`} style={{ left: note.left, top: note.top }}>
          {note.list.map((i) => <p key={i}><b lang="ja">{line.kana[i]}</b>{say(i)}{numbers(i) && <small>{numbers(i)}</small>}</p>)}
        </div>
      )}
    </div>
  )
}
/** Your mark is a diamond, so the two voices differ in shape as well as colour. */
const gem = (x: number, y: number, r = 5.5) => `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`
