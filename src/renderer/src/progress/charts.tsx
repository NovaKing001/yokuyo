import { useState } from 'react'
import { useSize } from '@/lib/hooks'
import { plural } from '@/lib/format'
import type { Day, WeakSpot } from './stats'

const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  return <div className="chart-tip" style={{ left: Math.min(Math.max(x, 70), Math.max(70, width - 70)), top: y }}>{children}</div>
}

/** Average grade per practice day. Days without practice are left out, not drawn as zero. */
export function ScoreChart({ days }: { days: Day[] }) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const [on, setOn] = useState<number | null>(null)
  const h = 210
  const pad = { l: 34, r: 44, t: 16, b: 26 }
  const t0 = days[0].at
  const t1 = days[days.length - 1].at
  const x = (t: number) => (t1 === t0 ? (pad.l + width - pad.r) / 2 : pad.l + ((t - t0) / (t1 - t0)) * (width - pad.l - pad.r))
  const y = (v: number) => h - pad.b - (v / 100) * (h - pad.t - pad.b)
  const pts = days.map((d) => ({ x: x(d.at), y: y(d.average), d }))
  const last = pts[pts.length - 1]
  const nearest = (px: number) => pts.reduce((b, p, i) => (Math.abs(p.x - px) < Math.abs(pts[b].x - px) ? i : b), 0)
  const hit = on === null ? null : pts[on]
  return (
    <div className="chart" ref={ref} tabIndex={0} role="group" aria-label="Average score per day. Use the arrow keys to read each day."
      onFocus={() => setOn((v) => v ?? pts.length - 1)} onBlur={() => setOn(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setOn(Math.max(0, (on ?? pts.length) - 1))
        if (e.key === 'ArrowRight') setOn(Math.min(pts.length - 1, (on ?? -1) + 1))
      }}
      onPointerMove={(e) => setOn(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))} onPointerLeave={() => setOn(null)}>
      {width > 0 && (
        <svg width={width} height={h} aria-hidden>
          {[0, 50, 100].map((v) => <g key={v}><line className="chart-grid" x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} /><text className="chart-tick" x={pad.l - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
          <text className="chart-tick" x={pts[0].x} y={h - 6} textAnchor={pts.length > 1 ? 'start' : 'middle'}>{date(t0)}</text>
          {pts.length > 1 && <text className="chart-tick" x={last.x} y={h - 6} textAnchor="end">{date(t1)}</text>}
          {hit && <line className="chart-cross" x1={hit.x} x2={hit.x} y1={pad.t} y2={h - pad.b} />}
          <polyline className="chart-line" points={pts.map((p) => `${p.x},${p.y}`).join(' ')} />
          {pts.map((p, i) => (pts.length < 32 || i === on || i === pts.length - 1) && <circle key={p.d.key} className="chart-dot" cx={p.x} cy={p.y} r={i === on ? 6 : 4} />)}
          <text className="chart-end" x={last.x + 10} y={last.y + 5}>{Math.round(last.d.average)}</text>
        </svg>
      )}
      {hit && <Tip x={hit.x} y={hit.y - 12} width={width}><b>{Math.round(hit.d.average)}</b> {date(hit.d.at)}, {plural(hit.d.takes, 'take')}</Tip>}
    </div>
  )
}

/** Lines practised on each of the last days, against the goal. */
export function GoalChart({ days, goal }: { days: { at: number; lines: number }[]; goal: number }) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const [on, setOn] = useState<number | null>(null)
  const h = 130
  const pad = { l: 0, r: 0, t: 20, b: 22 }
  const max = Math.max(goal * 1.15, ...days.map((d) => d.lines))
  const slot = width / days.length
  const bar = Math.min(22, slot - 4)
  const y = (v: number) => h - pad.b - (v / max) * (h - pad.t - pad.b)
  return (
    <div className="chart" ref={ref} onPointerLeave={() => setOn(null)}>
      {width > 0 && (
        <svg width={width} height={h} role="img" aria-label={`Lines per day for the last ${days.length} days, goal ${goal}`}>
          <line className="chart-grid" x1={0} x2={width} y1={h - pad.b} y2={h - pad.b} />
          {days.map((d, i) => {
            const x = i * slot + (slot - bar) / 2
            const top = y(d.lines)
            const r = Math.min(4, h - pad.b - top)
            return (
              <g key={d.at} onPointerEnter={() => setOn(i)}>
                <rect x={i * slot} y={0} width={slot} height={h} fill="transparent" />
                {d.lines > 0 && <path className={d.lines >= goal ? 'chart-bar is-met' : 'chart-bar'} d={`M${x} ${h - pad.b}V${top + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${h - pad.b}Z`} />}
                {(i === 0 || i === days.length - 1) && <text className="chart-tick" x={i ? width : 0} y={h - 5} textAnchor={i ? 'end' : 'start'}>{i ? 'Today' : date(d.at)}</text>}
              </g>
            )
          })}
          <line className="chart-goal" x1={0} x2={width} y1={y(goal)} y2={y(goal)} />
          <text className="chart-tick" x={0} y={y(goal) - 6}>Goal {goal}</text>
        </svg>
      )}
      {on !== null && <Tip x={(on + 0.5) * slot} y={y(days[on].lines) - 8} width={width}><b>{plural(days[on].lines, 'line')}</b> {date(days[on].at)}</Tip>}
    </div>
  )
}

/** Same language as the stage: the ribbon is the original, the kana sit where your voice tends to land. */
export function WeakChart({ spots }: { spots: WeakSpot[] }) {
  const [ref, { width }] = useSize<HTMLDivElement>()
  const [on, setOn] = useState<number | null>(null)
  const h = 260
  const mid = h / 2
  const reach = Math.max(2, ...spots.map((s) => Math.abs(s.mean)))
  const scale = (h / 2 - 48) / reach
  const slot = Math.min(110, width / Math.max(1, spots.length))
  return (
    <div className="chart weak-chart" ref={ref} onPointerLeave={() => setOn(null)}>
      {width > 0 && (
        <svg width={width} height={h} role="img" aria-label={`Kana you tend to miss: ${spots.map((s) => `${s.label} ${Math.abs(s.mean).toFixed(1)} semitones too ${s.mean > 0 ? 'high' : 'low'}`).join(', ')}`}>
          <rect className="weak-band" x={0} y={mid - 0.6 * scale} width={width} height={1.2 * scale} rx={Math.min(12, 0.6 * scale)} />
          <text className="chart-tick" x={0} y={16}>Too high</text>
          <text className="chart-tick" x={0} y={h - 8}>Too low</text>
          {spots.map((s, i) => {
            const x = slot * (i + 0.5) + 24
            const y = mid - s.mean * scale
            const up = s.mean > 0
            return (
              <g key={s.label} onPointerEnter={() => setOn(i)}>
                <rect x={x - slot / 2} y={0} width={slot} height={h} fill="transparent" />
                <line className="weak-stem" x1={x} x2={x} y1={mid} y2={y} />
                <circle className="chart-dot" cx={x} cy={y} r={5} />
                <text className="weak-kana" lang="ja" x={x} y={up ? y - 13 : y + 32} textAnchor="middle">{s.label}</text>
              </g>
            )
          })}
        </svg>
      )}
      {on !== null && <Tip x={slot * (on + 0.5) + 24} y={spots[on].mean > 0 ? mid - 6 : mid - 0.6 * scale - 8} width={width}><b>{Math.abs(spots[on].mean).toFixed(1)} semitones too {spots[on].mean > 0 ? 'high' : 'low'}</b> on average, {spots[on].count} times</Tip>}
    </div>
  )
}
