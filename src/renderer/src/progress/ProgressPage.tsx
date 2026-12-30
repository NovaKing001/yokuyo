import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, Trash2, Mic } from 'lucide-react'
import type { TakeMeta } from '@shared/types'
import { Button, IconButton, Progress } from '@/components/ui'
import { useApp } from '@/store/app'
import { ago, isGreat, message, plural } from '@/lib/format'
import { byDay, dayKey, daysBack, lineStats, MIN_TAKES, streak, weakKana, weakPatterns } from './stats'
import { GoalChart, ScoreChart, WeakChart } from './charts'
import { Habits } from './Habits'
import { ThenNow } from './ThenNow'
import { useTakePlayer } from './player'

const WINDOW = 90

/** Takes on their way out: gone from the page, but only deleted once Undo is no longer on offer. */
const leaving = new Map<string, number>()
const UNDO_MS = 13_000

export function ProgressPage() {
  const { items, settings, go, fail, toast } = useApp()
  const [takes, setTakes] = useState<TakeMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(8)
  const reload = useRef<() => void>(undefined)
  const player = useTakePlayer()
  const { playing } = player

  useEffect(() => {
    let live = true
    const load = () => window.yokuyo.takes.list().then((t) => { if (live) { setTakes(t.filter((x) => !leaving.has(x.id))); setError(null) } }, (e: unknown) => live && setError(message(e)))
    void load()
    const off = window.yokuyo.takes.onChange(load)
    reload.current = load
    return () => { live = false; reload.current = undefined; off() }
  }, [])

  const stats = useMemo(() => {
    const all = takes ?? []
    const now = Date.now()
    const days = byDay(all)
    const recent = all.filter((t) => t.createdAt >= daysBack(now, WINDOW))
    const lines = lineStats(all)
    return {
      today: days.get(dayKey(now))?.lines ?? 0,
      streak: streak(all, now),
      twoWeeks: Array.from({ length: 14 }, (_, i) => { const at = daysBack(now, 13 - i); return { at, lines: days.get(dayKey(at))?.lines ?? 0 } }),
      days: [...days.values()].filter((d) => d.lines && d.at >= daysBack(now, WINDOW)).sort((a, b) => a.at - b.at),
      kana: weakKana(recent).slice(0, 8),
      patterns: weakPatterns(recent).slice(0, 4),
      recent: recent.length,
      practiced: [...lines].sort((a, b) => b.count - a.count || b.best - a.best).slice(0, 5),
      best: [...lines].sort((a, b) => b.best - a.best).slice(0, 5),
    }
  }, [takes])

  const title = (id: string) => items.find((i) => i.id === id)?.title
  const open = (mediaId: string, at: number) => go({ name: 'studio', mediaId, at })
  const remove = (t: TakeMeta) => {
    if (playing === t.id) player.stop()
    leaving.set(t.id, window.setTimeout(() => { window.yokuyo.takes.remove(t.id).catch(fail).finally(() => leaving.delete(t.id)) }, UNDO_MS))
    reload.current?.()
    toast('Deleted the take', 'info', { label: 'Undo', run: () => { clearTimeout(leaving.get(t.id)); leaving.delete(t.id); reload.current?.() } })
  }
  const replay = (t: TakeMeta) => (playing === t.id ? player.stop() : void player.play(t))

  if (error) return <main className="page"><h1>Progress</h1><p role="alert">Your takes could not be loaded. {error}</p></main>
  if (!takes) return <main className="page" aria-busy="true"><h1>Progress</h1></main>
  if (!takes.length) {
    const sample = items.find((i) => i.source.type === 'sample') ?? items[0]
    return (
      <main className="page progress-empty">
        <h1>Progress</h1>
        <p>Grade your first line and this page starts to fill: your goal for the day, how your score moves, and which kana you tend to say too high or too low.</p>
        {sample ? <Button variant="voice" onClick={() => go({ name: 'studio', mediaId: sample.id })}><Mic size={17} aria-hidden />Practice “{sample.title}”</Button> : <Button variant="solid" onClick={() => go({ name: 'library' })}>Add something to practice</Button>}
      </main>
    )
  }

  const goal = settings.dailyGoalLines
  const left = Math.max(0, goal - stats.today)
  const enough = stats.recent >= MIN_TAKES
  return (
    <main className="page progress-page">
      <h1>Progress</h1>
      <section className="today" aria-labelledby="today">
        <div className="today-goal">
          <h2 id="today">Today</h2>
          <p className="today-count"><b>{stats.today}</b> of {plural(goal, 'line')}</p>
          <Progress value={Math.min(1, stats.today / Math.max(1, goal))} label="Goal for today" />
          <p className="quiet">{left ? `${plural(left, 'more line')} to reach your goal.` : 'You reached your goal for today.'} {stats.streak > 1 ? `You have practiced ${stats.streak} days in a row.` : stats.streak === 1 ? 'Practice tomorrow too and a streak begins.' : ''}</p>
        </div>
        <div className="today-days"><h3>Lines per day</h3><GoalChart days={stats.twoWeeks} goal={goal} /></div>
      </section>

      <section aria-labelledby="habits">
        <h2 id="habits">Your habits this week</h2>
        <Habits takes={takes} open={open} title={title} />
      </section>

      <section aria-labelledby="then">
        <h2 id="then">Then and now</h2>
        <ThenNow takes={takes} player={player} open={open} title={title} />
      </section>

      <section aria-labelledby="scores">
        <h2 id="scores">Your score over time</h2>
        {stats.days.length >= 2 ? (
          <>
            <p className="quiet">Average of all takes of whole lines on each day you practiced, last {WINDOW} days.</p>
            <ScoreChart days={stats.days} />
            <details className="chart-table"><summary>Show as a table</summary>
              <table><thead><tr><th>Day</th><th>Average</th><th>Takes</th><th>Lines</th></tr></thead>
                <tbody>{[...stats.days].reverse().map((d) => <tr key={d.key}><td>{new Date(d.at).toLocaleDateString()}</td><td>{Math.round(d.average)}</td><td>{d.takes}</td><td>{d.lines}</td></tr>)}</tbody></table>
            </details>
          </>
        ) : <p className="quiet">One day so far{stats.days[0] ? `, with an average of ${Math.round(stats.days[0].average)}` : ''}. The curve starts with your second day.</p>}
      </section>

      <section aria-labelledby="weak">
        <h2 id="weak">Where your pitch tends to slip</h2>
        {!enough ? <p className="quiet">{plural(MIN_TAKES - stats.recent, 'more take')} needed before a habit can be told from chance.</p>
          : !stats.kana.length && !stats.patterns.length ? <p className="quiet">No habit stands out: your slips go both ways about equally.</p> : (
            <>
              {stats.kana.length > 0 && <><p className="quiet">The band is the original. Each kana sits where your voice lands on average.</p><WeakChart spots={stats.kana} /></>}
              {stats.patterns.length > 0 && (
                <ul className="patterns">{stats.patterns.map((p) => <li key={p.label}><strong>{p.label}</strong><span>{Math.abs(p.mean).toFixed(1)} semitones too {p.mean > 0 ? 'high' : 'low'} on average, seen {p.count} times</span></li>)}</ul>
              )}
              {stats.recent < 25 && <p className="quiet">Based on only {plural(stats.recent, 'take')}, so take it as a hint.</p>}
            </>
          )}
      </section>

      <section className="line-lists">
        {([['Best lines', stats.best], ['Most practiced', stats.practiced]] as const).map(([name, list]) => (
          <div key={name}>
            <h2>{name}</h2>
            <ol>{list.map((l) => (
              <li key={l.key}><button type="button" disabled={!title(l.mediaId)} onClick={() => open(l.mediaId, l.cueStart)}>
                <span lang="ja">{l.text || 'Phrase'}</span>
                <span className="time">{name === 'Best lines' ? Math.round(l.best) : l.count > 1 ? `${l.count} takes, ${Math.round(l.first)} to ${Math.round(l.best)}` : '1 take'}</span>
              </button></li>
            ))}</ol>
          </div>
        ))}
      </section>

      <section aria-labelledby="recent">
        <h2 id="recent">Recent takes</h2>
        <ul className="takes">
          {takes.slice(0, more).map((t) => (
            <li key={t.id}>
              {t.audioUrl ? <IconButton label={playing === t.id ? 'Stop' : 'Play your recording'} onClick={() => replay(t)}>{playing === t.id ? <Pause size={18} /> : <Play size={18} />}</IconButton> : <span className="no-audio" data-tip="This recording was not kept" />}
              <button type="button" className="take-open" disabled={!title(t.mediaId)} onClick={() => open(t.mediaId, t.cueStart)}>
                <span lang="ja">{t.cueText.replace(/\n/g, ' ') || 'Phrase'}</span>
                <small lang="ja">{t.part && <span lang="en">Picked words, from </span>}{title(t.mediaId) ?? 'No longer in your library'}</small>
              </button>
              <span className="time take-when">{ago(t.createdAt)}</span>
              <span className={`take-score ${isGreat(t.total) ? 'is-great' : ''}`}><b>{Math.round(t.total)}</b> {t.grade}</span>
              <IconButton label="Delete this take" onClick={() => remove(t)}><Trash2 size={16} /></IconButton>
            </li>
          ))}
        </ul>
        {takes.length > more && <Button onClick={() => setMore(more + 20)}>Show more</Button>}
      </section>
    </main>
  )
}
