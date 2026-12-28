import type { PatternId } from '@/lib/patterns'

const W = 480
const H = 176
/** The original's melody and the learner's over the same kana, each around its own middle. Four heights belong to each kana. */
export function TwoMelodies({ kana, original, yours, id, name = 'Original' }: { kana: string[]; original: number[]; yours: number[]; id: PatternId; /** when it isn't a recording */ name?: string }) {
  const step = W / kana.length
  const all = [...original, ...yours]
  const mid = (Math.max(...all) + Math.min(...all)) / 2
  const span = Math.max(10, Math.max(...all) - Math.min(...all) + 1)
  const line = (v: number[]) => v.map((st, i) => `${i ? 'L' : 'M'}${(step * (i + 0.5)) / 4},${((0.5 - (st - mid) / span) * (H - 58) + 12).toFixed(1)}`).join('')
  return (
    <figure className={`two-melodies pat-${id}`}>
      <svg className="measured" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Your melody of ${kana.join('')} beside the original`}>
        {kana.slice(1).map((_, i) => <line key={i} x1={step * (i + 1)} x2={step * (i + 1)} y1={4} y2={H - 38} />)}
        <path d={line(original)} />
        <path className="is-yours" d={line(yours)} />
        {kana.map((k, i) => <text key={i} x={step * (i + 0.5)} y={H - 10} textAnchor="middle" lang="ja">{k}</text>)}
      </svg>
      <figcaption><span><i aria-hidden />{name}</span><span className="is-yours"><i aria-hidden />You</span></figcaption>
    </figure>
  )
}
