import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Cue } from '@shared/types'
import { clock } from '@/lib/format'
import { reducedMotion } from '@/lib/theme'
import { KnownLine } from '@/known/KnownLine'
import { useApp } from '@/store/app'
import { useWatch, useWatcher } from './context'

const Row = memo(function Row({ cue, index, current, near, go }: { cue: Cue; index: number; current: boolean; near: boolean; go: (i: number) => void }) {
  return (
    <li aria-current={current || undefined}>
      <button type="button" className="time" aria-label={`Play from ${clock(cue.start)}`} onClick={() => go(index)}>{clock(cue.start)}</button>
      <span lang="ja" data-scan="hover" data-scan-cue={cue.id} onDoubleClick={() => go(index)}><KnownLine cue={cue} near={near} /></span>
    </li>
  )
})

/** All lines, with the one that is said in the middle. The page only draws the rows that can be seen. */
export function Lines({ top }: { top?: ReactNode }) {
  const c = useWatcher()
  const cues = useWatch((s) => s.cues)
  const index = useWatch((s) => s.index)
  const box = useRef<HTMLDivElement>(null)
  const touched = useRef(-Infinity)
  const go = useRef((i: number) => { touched.current = -Infinity; c.go(i) }).current
  useEffect(() => {
    const el = box.current!
    const row = el.querySelector<HTMLElement>('[aria-current]')
    if (!row || performance.now() - touched.current < 5000) return
    const top = row.offsetTop - (el.clientHeight - row.offsetHeight) / 2
    el.scrollTo({ top, behavior: Math.abs(top - el.scrollTop) > el.clientHeight || reducedMotion() ? 'auto' : 'smooth' })
  }, [index, cues])
  // Only the rows around what can be seen are taken apart for their statuses.
  const marks = useApp((s) => s.settings.knownWords && s.settings.knownInList)
  const [near, setNear] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    if (!marks) return
    const rows = [...box.current!.querySelectorAll('li')]
    const at = new Map<Element, number>(rows.map((r, i) => [r, i]))
    setNear(new Set())
    const io = new IntersectionObserver((list) => setNear((had) => {
      const next = new Set(had)
      for (const e of list) if (e.isIntersecting) next.add(at.get(e.target)!); else next.delete(at.get(e.target)!)
      return next
    }), { root: box.current, rootMargin: '200px 0px' })
    rows.forEach((r) => io.observe(r))
    return () => io.disconnect()
  }, [marks, cues])
  const touch = () => { touched.current = performance.now() }
  return (
    <div className="watch-lines" ref={box} role="region" aria-label="Lines" tabIndex={-1} onWheel={touch} onPointerDown={touch}>
      {top}
      <ol>{cues.map((cue, i) => <Row key={cue.id} cue={cue} index={i} current={i === index} near={near.has(i)} go={go} />)}</ol>
    </div>
  )
}
