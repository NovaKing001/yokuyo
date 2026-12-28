import type { PairKind } from '@shared/types'

export interface BeatRow { name: string; kana: string[]; /** seconds of each kana */ sec: number[]; /** the word with the extra kana */ long: boolean; on?: boolean; yours?: boolean }

const W = 520
const ROW = 58
const LABEL = 92
/** How long each kana lasts, one row for each voice, all on the same clock. The beat that makes the difference stands out. */
export function Beats({ rows: given, extra, kind }: { rows: BeatRow[]; extra: number; kind: PairKind }) {
  // Nothing in the sound marks where the second half of a long vowel begins, so both beats share their time.
  const rows = given.map((r) => {
    if (kind !== 'long' || !r.long) return r
    const half = (r.sec[extra - 1] + r.sec[extra]) / 2
    return { ...r, sec: r.sec.map((s, i) => (i === extra || i === extra - 1 ? half : s)) }
  })
  const total = Math.max(...rows.map((r) => r.sec.reduce((a, b) => a + b, 0)))
  const scale = (W - LABEL - 8) / total
  return (
    <svg className="beats" viewBox={`0 0 ${W} ${ROW * rows.length + 4}`} role="img" aria-label={rows.map((r) => `${r.name}: ${r.kana.map((k, i) => `${k} ${Math.round(r.sec[i] * 1000)} ms`).join(', ')}`).join('. ')}>
      {rows.map((r, n) => {
        let x = LABEL
        const y = ROW * n + 6
        return (
          <g key={n} className={`${r.yours ? 'is-yours' : ''} ${r.on === false ? 'is-off' : ''}`}>
            <text className="beats-name" x={0} y={y + 29}>{r.name}</text>
            {r.kana.map((k, i) => {
              const w = r.sec[i] * scale
              const at = x
              x += w
              return (
                <g key={i}>
                  <rect className={r.long && i === extra ? 'is-extra' : ''} x={at + 1.5} y={y} width={Math.max(3, w - 3)} height={ROW - 14} rx={7} />
                  <text x={at + w / 2} y={y + 29} textAnchor="middle" lang="ja" style={{ fontSize: Math.max(9, Math.min(19, (w - 4) / Math.max(1, k.length * 0.85))) }}>{k}</text>
                </g>
              )
            })}
          </g>
        )
      })}
    </svg>
  )
}
