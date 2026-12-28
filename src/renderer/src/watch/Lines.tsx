import { memo, useEffect, useRef } from 'react'
import type { Cue } from '@shared/types'
import { clock } from '@/lib/format'
import { reducedMotion } from '@/lib/theme'
import { useWatch, useWatcher } from './context'

const Row = memo(function Row({ cue, index, current, go }: { cue: Cue; index: number; current: boolean; go: (i: number) => void }) {
  return (
    <li aria-current={current || undefined}>
      <button type="button" className="time" aria-label={`Play from ${clock(cue.start)}`} onClick={() => go(index)}>{clock(cue.start)}</button>
      <span lang="ja" data-scan="hover" data-scan-cue={cue.id} onDoubleClick={() => go(index)}>{cue.text.replace(/\s*\n\s*/g, ' ')}</span>
    </li>
  )
})

/** All lines, with the one that is said in the middle. The page only draws the rows that can be seen. */
export function Lines() {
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
  const touch = () => { touched.current = performance.now() }
  return (
    <div className="watch-lines" ref={box} role="region" aria-label="Lines" tabIndex={-1} onWheel={touch} onPointerDown={touch}>
      <ol>{cues.map((cue, i) => <Row key={cue.id} cue={cue} index={i} current={i === index} go={go} />)}</ol>
    </div>
  )
}
