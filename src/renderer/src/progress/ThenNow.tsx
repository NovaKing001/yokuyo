import { useMemo, useState } from 'react'
import { AudioLines, Mic, Square } from 'lucide-react'
import type { TakeMeta } from '@shared/types'
import { Button } from '@/components/ui'
import { ago } from '@/lib/format'
import { heightsOf, thenNow, type ThenNow as Pair } from '@/lib/thennow'
import { segments } from '@/lib/wordgraph'
import type { useTakePlayer } from './player'

const COL = 34
const H = 84
/** The original as a ribbon, the first take as a thin line and the latest as a full one. */
function Heights({ pair }: { pair: Pair }) {
  const h = heightsOf(pair)
  if (!h || h.kana.length > 24) return null
  const all = [...h.original, ...h.first, ...h.latest].filter((v): v is number => v !== null)
  const [lo, hi] = [Math.min(...all), Math.max(...all)]
  const scale = (H - 38) / Math.max(6, hi - lo)
  const y = (v: number) => 10 + (hi - v) * scale
  const x = (i: number) => COL * (i + 0.5)
  const path = (v: (number | null)[]) => segments(v).map((s) => `M${s.map((i) => `${x(i)},${y(v[i]!).toFixed(1)}`).join('L')}${s.length === 1 ? 'h0.1' : ''}`).join('')
  return (
    <svg className="then-graph" viewBox={`0 0 ${COL * h.kana.length} ${H}`} width={COL * h.kana.length} height={H} role="img" aria-label="Height of each kana in the original, in your first take and in your latest take">
      <path className="is-original" d={path(h.original)} />
      <path className="is-first" d={path(h.first)} />
      <path className="is-latest" d={path(h.latest)} />
      {h.kana.map((k, i) => <text key={i} x={x(i)} y={H - 4} textAnchor="middle" lang="ja">{k}</text>)}
    </svg>
  )
}

export function ThenNow({ takes, player, open, title }: { takes: TakeMeta[]; player: ReturnType<typeof useTakePlayer>; open: (mediaId: string, at: number) => void; title: (id: string) => string | undefined }) {
  const pairs = useMemo(() => thenNow(takes), [takes])
  const [more, setMore] = useState(3)
  const { playing, play, stop } = player
  if (!pairs.length) return <p className="quiet">Record the same line twice and you can hear your first take next to your latest one here.</p>
  const Take = ({ t, name }: { t: TakeMeta; name: string }) => {
    const on = playing === t.id
    return (
      <Button data-on={on} onClick={() => (on ? stop() : void play(t))}>
        {on ? <Square size={14} fill="currentColor" aria-hidden /> : <Mic size={16} aria-hidden />}{name} <b>{Math.round(t.total)}</b><small>{ago(t.createdAt)}</small>
      </Button>
    )
  }
  return (
    <>
      <p className="then-key quiet"><i className="is-original" />Original <i className="is-first" />First take <i className="is-latest" />Latest take</p>
      <ul className="then-list">
        {pairs.slice(0, more).map((p) => (
          <li key={p.key}>
            <div className="then-line">
              <button type="button" className="link-line" lang="ja" disabled={!title(p.first.mediaId)} onClick={() => open(p.first.mediaId, p.first.cueStart)}>{p.latest.cueText.replace(/\n/g, ' ')}</button>
              <Heights pair={p} />
            </div>
            <div className="then-play">
              <Take t={p.first} name="First" /><Take t={p.latest} name="Latest" />
              <Button variant="plain" onClick={() => void play(p.first, p.latest)}><AudioLines size={16} aria-hidden />Both, one after the other</Button>
            </div>
          </li>
        ))}
      </ul>
      {pairs.length > more && <Button onClick={() => setMore(more + 10)}>Show more</Button>}
    </>
  )
}
