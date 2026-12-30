import { useEffect, useId, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui'
import type { Sound } from '@/lib/sounds'
import { THROAT, UPPER_BACK, blend, lowerPath, tonguePath, upperPath, velumPath, type Shape, type Step } from './shapes'

/** Shown this many times slower than speech, or nobody could follow it. */
const SLOW = 3.2
const MOVE = 0.45

/** The shape at a moment of the slowed-down loop, and the step it belongs to. */
export function shapeAt(steps: Step[], ms: number): { shape: Shape; step: number } {
  const all = steps.reduce((s, x) => s + x.ms, 0)
  let t = (ms / SLOW) % all, i = 0
  while (t >= steps[i].ms) t -= steps[i++].ms
  const from = steps[(i + steps.length - 1) % steps.length].shape, p = Math.min(1, t / (steps[i].ms * MOVE)), ease = p * p * (3 - 2 * p)
  return { shape: blend(from, steps[i].shape, ease), step: i }
}
/** The step that shows what matters: where something touches or nearly does. */
export const keyStep = (steps: Step[]): number => Math.max(0, steps.findIndex((s) => s.touch === 'closed') >= 0 ? steps.findIndex((s) => s.touch === 'closed') : steps.findIndex((s) => s.touch))

export function MouthPicture({ shape, step, ghost, label }: { shape: Shape; step: Step; ghost?: Shape; label: string }) {
  const arrow = useId()
  return (
    <svg className="mouth" viewBox="0 20 372 352" role="img" aria-label={label}>
      <defs><marker id={arrow} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M1 1L8 5L1 9" className="mouth-head" /></marker></defs>
      <path className="mouth-flesh" d={`${upperPath(shape)}${UPPER_BACK}`} />
      <path className="mouth-flesh" d={THROAT} />
      <path className="mouth-flesh" d={lowerPath(shape)} />
      <path className="mouth-velum" d={velumPath(shape)} />
      <path className="mouth-tongue" d={tonguePath(shape)} />
      <text className="mouth-name is-tongue" x={236} y={278}>tongue</text>
      <text className="mouth-name" x={270} y={106} textAnchor="middle">soft palate</text>
      <text className="mouth-name" x={176} y={104} textAnchor="middle">nose</text>
      {ghost && <g className="mouth-ghost"><path d={tonguePath(ghost)} /><path d={lowerPath(ghost)} /><path d={upperPath(ghost)} /></g>}
      {step.spot && <circle className={`mouth-spot is-${step.touch}`} cx={step.spot[0]} cy={step.spot[1]} r={13} />}
      {(step.air === 'mouth' || step.air === 'both') && <path className="mouth-air" d={`M${46 - shape.round} ${193 + shape.lips * 0.3}h-34`} markerEnd={`url(#${arrow})`} />}
      {(step.air === 'nose' || step.air === 'both') && <path className="mouth-air" d="M54 162C48 172 38 180 26 184" markerEnd={`url(#${arrow})`} />}
      {step.voice && <g className="mouth-voice"><path d="M290 346q7 -9 14 0t14 0" /><path d="M290 358q7 -9 14 0t14 0" /></g>}
    </svg>
  )
}

export function Mouth({ sound }: { sound: Sound }) {
  const { steps, not } = sound
  const [at, setAt] = useState(() => keyStep(steps))
  const [moving, setMoving] = useState(false)
  const [ghost, setGhost] = useState(false)
  const [frame, setFrame] = useState<{ shape: Shape; step: number } | null>(null)
  useEffect(() => {
    if (!moving) return setFrame(null)
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => { setFrame(shapeAt(steps, Math.max(0, t - t0))); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [moving, steps])
  const now = frame?.step ?? at
  const step = steps[now]
  return (
    <figure className="mouth-box">
      <MouthPicture shape={frame?.shape ?? step.shape} step={step} ghost={ghost ? not?.shape : undefined} label={`Side view of the mouth. ${step.say}.`} />
      <figcaption>
        <ol className="mouth-steps">
          {steps.map((s, i) => (
            <li key={i}><button type="button" aria-current={i === now ? 'step' : undefined} onClick={() => { setMoving(false); setAt(i) }}>{steps.length > 1 && <b>{i + 1}</b>}<span>{s.say}</span></button></li>
          ))}
        </ol>
        <div className="row">
          {steps.length > 1 && <Button data-on={moving} shortcut="mouth" onClick={() => setMoving(!moving)}>{moving ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{moving ? 'Stop' : 'Show it moving'}</Button>}
          {not && <Button className="btn-toggle" aria-pressed={ghost} onClick={() => setGhost(!ghost)}>Compare with {not.name}</Button>}
        </div>
        {ghost && not && <p className="mouth-not"><i aria-hidden />{not.text}</p>}
        <p className="mouth-key quiet">
          {step.touch && <span><i className={`is-${step.touch}`} />{step.touch === 'closed' ? 'Closed here' : 'Narrow gap'}</span>}
          <span>{step.voice ? 'Voice on' : 'Voice off'}</span>
          {step.air && <span>Air through the {step.air === 'both' ? 'mouth and nose' : step.air}</span>}
        </p>
      </figcaption>
    </figure>
  )
}
