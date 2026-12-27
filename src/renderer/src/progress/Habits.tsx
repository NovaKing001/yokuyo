import { useMemo } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import type { TakeMeta } from '@shared/types'
import { Button } from '@/components/ui'
import { plural } from '@/lib/format'
import { ENOUGH, HABIT_TEXT, habitReport, type Habit } from '@/lib/habits'

const TREND: Record<Habit['trend'], string | null> = { better: 'Getting better', worse: 'More often than before', same: 'About the same as before', unknown: null }

/** One bar for each week, as high as the share of times it happened. Weeks with too little practice stay empty. */
function Weeks({ habit }: { habit: Habit }) {
  const w = 20
  const h = 46
  const said = habit.weeks.map((x, i) => (x.of >= ENOUGH ? `${i === habit.weeks.length - 1 ? 'this week' : plural(habit.weeks.length - 1 - i, 'week') + ' ago'} ${Math.round((x.hits / x.of) * 100)}%` : null)).filter(Boolean)
  return (
    <svg className="habit-weeks" width={w * habit.weeks.length} height={h + 18} role="img" aria-label={`Share per week: ${said.join(', ')}`}>
      {habit.weeks.map((x, i) => {
        const on = x.of >= ENOUGH
        const top = on ? Math.max(3, (x.hits / x.of) * h) : 0
        return on
          ? <rect key={i} className={i === habit.weeks.length - 1 ? 'is-now' : ''} x={i * w + 3} y={h - top} width={w - 6} height={top} rx={3} />
          : <circle key={i} cx={i * w + w / 2} cy={h - 2} r={1.5} />
      })}
      <text x={w * habit.weeks.length} y={h + 15} textAnchor="end">this week</text>
    </svg>
  )
}

/** The kana around the one it is about. */
function Example({ take, at }: { take: TakeMeta; at: number }) {
  const k = take.morae.map((m) => m.kana)
  const from = Math.max(0, at - 3)
  const to = Math.min(k.length, at + 4)
  return <span lang="ja">{from > 0 && '…'}{k.slice(from, at).join('')}<b>{k[at]}</b>{k.slice(at + 1, to).join('')}{to < k.length && '…'}</span>
}

export function Habits({ takes, open, title }: { takes: TakeMeta[]; open: (mediaId: string, at: number) => void; title: (id: string) => string | undefined }) {
  const report = useMemo(() => habitReport(takes), [takes])
  if (!report.now.length && !report.gone.length) {
    return (
      <p className="quiet">
        {report.takes < 5 ? `Yokuyo looks for patterns such as peaking one kana late. ${report.takes ? `It has ${plural(report.takes, 'take')} from the last seven days so far, and` : 'It'} needs a few more to tell a habit from chance.`
          : `Nothing stands out in your ${plural(report.takes, 'take')} from the last seven days: your slips are not of one kind.`}
      </p>
    )
  }
  return (
    <>
      <p className="quiet">From {plural(report.takes, 'take')} in the last seven days.</p>
      <ul className="habits">
        {report.now.map((h) => {
          const text = HABIT_TEXT[h.id]
          const examples = h.examples.filter((e) => title(e.take.mediaId))
          return (
            <li key={h.id}>
              <div className="habit-text">
                <h3>{text.name}</h3>
                <p><b>{h.now.hits} of {h.now.of}</b> {text.chance[1]}{TREND[h.trend] && <span className={`habit-trend is-${h.trend}`}>{h.trend === 'better' ? <TrendingDown size={16} aria-hidden /> : h.trend === 'worse' ? <TrendingUp size={16} aria-hidden /> : null}{TREND[h.trend]}</span>}</p>
                <p className="quiet">{text.about}</p>
                <p className="habit-tip">{text.tip}</p>
                {examples.length > 0 && <p className="habit-try">Practise it here: {examples.map((e) => <Button key={e.take.id} variant="soft" onClick={() => open(e.take.mediaId, e.take.cueStart)}><Example {...e} /></Button>)}</p>}
              </div>
              <Weeks habit={h} />
            </li>
          )
        })}
        {report.gone.map((h) => (
          <li key={h.id} className="is-gone">
            <div className="habit-text"><h3>No longer a habit: {HABIT_TEXT[h.id].name.replace(/^You/, 'you')}</h3><p>Only {h.now.hits} of {h.now.of} {HABIT_TEXT[h.id].chance[1]} this week.</p></div>
            <Weeks habit={h} />
          </li>
        ))}
      </ul>
    </>
  )
}
