import { useEffect, useMemo } from 'react'
import { ArrowRight, X } from 'lucide-react'
import type { Measure, TakeMeta } from '@shared/types'
import { Button, IconButton } from '@/components/ui'
import { ago, plural } from '@/lib/format'
import { checksToday, gap, loopedLines, withGraph, type LoopedLine } from '@/lib/looped'
import { inDays } from '@/lib/review'
import { SpotText } from '@/playlist/PlaylistPage'
import { useApp } from '@/store/app'
import { refreshLooped, saveLooped, useLooped } from './looped'

/** The score from memory, and next to it the one with the graph when the two were measured alike. */
export function ColdScore({ line, cold = line.cold, takes }: { line: LoopedLine; cold?: Measure & { at: number }; takes: TakeMeta[] }) {
  if (!cold) return null
  const graph = withGraph(line, cold, takes)
  return (
    <span className="cold-score">
      {graph && <span data-tip={`With the graph on the screen, ${ago(graph.at)}. Same line, same speed, same grading`}><small>With the graph</small><b>{Math.round(graph.score)}</b></span>}
      <span data-tip={`From memory, without sound or graph, ${ago(cold.at)}`}><small>Cold</small><b>{Math.round(cold.score)}</b></span>
      {graph && <small className="cold-gap">{gap(graph.score, cold.score)}</small>}
    </span>
  )
}

function Rows<L extends LoopedLine>({ lines, takes, when }: { lines: L[]; takes: TakeMeta[]; when: (l: L) => string }) {
  const fail = useApp((s) => s.fail)
  const items = useApp((s) => s.items)
  const toast = useApp((s) => s.toast)
  const remove = (l: LoopedLine) => {
    saveLooped({ line: l.id, drop: true }).then(() => toast('Taken out. It comes back only if you loop it again.'), fail)
  }
  return (
    <ul className="cold-list">
      {lines.map((l) => (
        <li key={l.id}>
          <span className="cold-line"><span lang="ja"><SpotText spot={l.spot} /></span><small className="quiet"><span lang="ja">{items.find((i) => i.id === l.spot.mediaId)?.title ?? 'This recording is no longer in your library'}</span><span>{when(l)}</span></small></span>
          <ColdScore line={l} takes={takes} />
          <IconButton label="Don’t ask me this line" onClick={() => remove(l)}><X size={18} /></IconButton>
        </li>
      ))}
    </ul>
  )
}

const went = (l: LoopedLine) => (!l.cold ? `Looped ${ago(l.loopedAt)}` : l.step ? `Went well ${l.step === 1 ? 'once' : `${l.step} times`}` : 'Again')

/** Apart from the words: these are lines to say from memory, and they are not in the count of the review. */
export function LoopedLines({ onStart }: { onStart: (list: LoopedLine[]) => void }) {
  const on = useApp((s) => s.settings.loopNextDay)
  const items = useApp((s) => s.items)
  const fail = useApp((s) => s.fail)
  const { ready, log, takes } = useLooped()
  useEffect(() => { if (on) refreshLooped().catch(fail) }, [on, fail])
  const { today, later } = useMemo(() => {
    const playable = new Set(items.filter((i) => !i.watchOnly && !i.missing).map((i) => i.id))
    const lines = loopedLines(log).filter((l) => !l.dropped)
    const today = checksToday(lines, takes, (id) => playable.has(id))
    const when = (l: LoopedLine) => (playable.has(l.spot.mediaId) ? l.due : Infinity)
    return { today, later: lines.filter((l) => !today.includes(l)).sort((a, b) => when(a) - when(b)).map((l) => ({ ...l, playable: playable.has(l.spot.mediaId) })) }
  }, [items, log, takes])
  if (!on || !ready || !(today.length + later.length)) return null
  const next = later.find((l) => l.playable && l.due > Date.now())
  return (
    <section className="cold" aria-labelledby="cold-title">
      <h2 id="cold-title">Lines you looped</h2>
      <p>With the graph in front of you, a line often goes better than it does later on its own. Say these from memory, without the sound or the graph, to see what stayed.</p>
      {today.length > 0 ? (
        <>
          <div className="review-start">
            <Button variant="solid" onClick={() => onStart(today)}>Check {plural(today.length, 'line')}<ArrowRight size={18} aria-hidden /></Button>
            <span className="quiet">About {plural(Math.max(1, Math.round(today.length / 3)), 'minute')}</span>
          </div>
          <Rows lines={today} takes={takes} when={went} />
        </>
      ) : <p className="quiet cold-none">{next && Number.isFinite(next.due) ? `Nothing to check today. The next line comes up ${inDays(next.due)}.` : 'Nothing to check today.'}</p>}
      {later.length > 0 && (
        <details>
          <summary>{today.length ? `${plural(later.length, 'more line')}` : plural(later.length, 'line')}</summary>
          <Rows lines={later} takes={takes} when={(l) => (!l.playable ? 'Can’t be played right now' : l.due === Infinity ? 'Stayed for good' : l.due > Date.now() ? `Comes up ${inDays(l.due)}` : 'Waits for another day')} />
        </details>
      )}
    </section>
  )
}
