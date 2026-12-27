import type { Clip } from '@/lib/lessons'
import { clipPattern, isHigh } from '@/lib/lessons'
import { PATTERNS, type PatternId } from '@/lib/patterns'
import { PatternName } from '@/components/PatternName'

const STEP = 46
/** The melody of a word as a dictionary draws it: one dot for each kana, high or low. */
export function Pattern({ kana, accent, id }: { kana: string[]; accent: number; id?: PatternId }) {
  const w = kana.length * STEP
  const at = kana.map((_, i) => [STEP * (i + 0.5), isHigh(accent, i) ? 12 : 38])
  return (
    <svg className={`pattern ${id ? `pat-${id}` : ''}`} viewBox={`0 0 ${w} 78`} width={w} height={78} aria-hidden>
      <polyline points={at.map((p) => p.join(',')).join(' ')} />
      {at.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={6} />)}
      {kana.map((k, i) => <text key={i} x={STEP * (i + 0.5)} y={70} textAnchor="middle" lang="ja">{k}</text>)}
    </svg>
  )
}

const W = 520
const H = 150
/** The melody that was really spoken, measured from the recording, over its kana. */
export function Measured({ clip }: { clip: Clip }) {
  const from = Math.max(0, clip.times[0][0] - 0.06)
  const to = clip.times[clip.times.length - 1][1] + 0.06
  const heard = clip.curve.filter((v): v is number => v !== null)
  const mid = (Math.max(...heard) + Math.min(...heard)) / 2
  const span = Math.max(10, Math.max(...heard) - Math.min(...heard) + 2)
  const x = (t: number) => ((t - from) / (to - from)) * W
  const y = (st: number) => (0.5 - (st - mid) / span) * (H - 46) + 8
  let d = ''
  clip.curve.forEach((v, i) => {
    const t = i * clip.hop
    if (v === null || t < from || t > to) return
    d += `${clip.curve[i - 1] == null || t - clip.hop < from ? 'M' : 'L'}${x(t).toFixed(1)},${y(v).toFixed(1)}`
  })
  return (
    <svg className={`measured pat-${clipPattern(clip)}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Measured melody of ${clip.kana.join('')}`}>
      {clip.times.slice(1).map(([s], i) => <line key={i} x1={x(s)} x2={x(s)} y1={4} y2={H - 34} />)}
      <path d={d} />
      {clip.times.map(([s, e], i) => <text key={i} x={x((s + e) / 2)} y={H - 8} textAnchor="middle" lang="ja">{clip.kana[i]}</text>)}
    </svg>
  )
}

/** The four patterns with their names, each on a word of three kana and が. */
export function PatternKey() {
  return (
    <ul className="pattern-key">
      {PATTERNS.map(({ id, about, example }) => (
        <li key={id}>
          <PatternName id={id} />
          <Pattern kana={example.kana} accent={example.accent} id={id} />
          <span>{about}</span>
          <small><span lang="ja">{example.word}が</span>, {example.meaning}</small>
        </li>
      ))}
    </ul>
  )
}
