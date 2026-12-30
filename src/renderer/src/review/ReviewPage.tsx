import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Mic } from 'lucide-react'
import { Button } from '@/components/ui'
import { plural } from '@/lib/format'
import { inDays, nextDue, standings, WEAK, type Due } from '@/lib/review'
import { useApp } from '@/store/app'
import { refreshReview, useReview } from './due'
import { LoopedLines } from './LoopedLines'
import { ColdSession } from './ColdSession'
import type { LoopedLine } from '@/lib/looped'
import { Session } from './Session'

/** The line around a word, with the word itself standing out. */
export function InLine({ due: { word }, line }: { due: Due; line?: string }) {
  const text = (line ?? word.line ?? word.take.cueText).replace(/\s*\n\s*/g, ' ')
  const at = text.indexOf(word.surface)
  if (at < 0 || text === word.surface) return <>{text}</>
  // Long lines are cut around the word.
  const from = at > 14 ? at - 12 : 0
  const to = Math.min(text.length, at + word.surface.length + 16)
  return <>{from > 0 && '…'}{text.slice(from, at)}<b>{word.surface}</b>{text.slice(at + word.surface.length, to)}{to < text.length && '…'}</>
}

export function ReviewPage() {
  const { go, fail, items } = useApp()
  const { ready, words, log, takes, list } = useReview()
  const [session, setSession] = useState<{ list: Due[]; n: number } | null>(null)
  const [checks, setChecks] = useState<LoopedLine[] | null>(null)
  useEffect(() => { refreshReview().catch(fail) }, [fail])
  const close = useCallback(() => { setSession(null); refreshReview().catch(fail) }, [fail])
  const next = useMemo(() => nextDue(words, log), [words, log])
  const counts = useMemo(() => {
    const all = [...standings(log)].filter(([card, s]) => !s.dropped && words.has(card)).map(([, s]) => s)
    return { learned: all.filter((s) => s.due === Infinity).length, learning: all.filter((s) => s.due !== Infinity).length }
  }, [log, words])

  if (session) return <Session key={session.n} list={session.list} onClose={close} />
  if (checks) return <ColdSession list={checks} onClose={() => { setChecks(null); close() }} />
  const lead = <p className="page-lead">The words you scored lowest on come back here over the next days, a little later each time you say them well. So do words you save from the dictionary.</p>
  if (!ready) return <main className="page review-page" aria-busy="true"><h1>Review</h1>{lead}<p className="quiet review-counts" role="status">Looking through your takes</p></main>
  const sample = items.find((i) => i.source.type === 'sample') ?? items[0]
  return (
    <main className="page review-page">
      <h1>Review</h1>
      {lead}
      {list.length > 0 ? (
        <>
          <div className="review-start">
            <Button variant="voice" className="main-btn" data-autofocus onClick={() => setSession({ list, n: Date.now() })}><Mic size={19} aria-hidden />Practice {plural(list.length, 'word')}</Button>
            <span className="quiet">About {plural(Math.max(1, Math.round(list.length / 3)), 'minute')}</span>
          </div>
          <ul className="review-list">
            {list.map((d) => (
              <li key={d.word.card}>
                <span className="review-word" lang="ja"><strong>{d.word.surface}</strong>{d.word.reading !== d.word.surface && <small>{d.word.reading}</small>}</span>
                <span className="review-line"><span lang="ja"><InLine due={d} /></span>{d.word.slip && <small className="quiet">Last time, {d.word.slip}</small>}</span>
                <span className="review-when quiet">{d.standing ? (d.standing.step ? `Went well ${d.standing.step === 1 ? 'once' : `${d.standing.step} times`}` : 'Again') : d.word.saved ? 'Saved' : 'New'}</span>
                <span className="review-score">{!d.word.unsaid && <b>{Math.round(d.word.score)}</b>}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="review-empty">
          {log.length > 0 || takes.length > 0 ? <h2><Check size={24} aria-hidden />Nothing to review today</h2> : <h2>No words yet</h2>}
          <p>{next ? `The next words come back ${inDays(next)}.`
            : takes.length ? `None of the words you have said lately scores below ${WEAK}. Practice new lines and the weak words turn up here by themselves.`
              : 'Practice a few lines first. The words that go wrong turn up here by themselves. You can also save words from the dictionary.'}</p>
          <Button variant={sample ? 'voice' : 'solid'} onClick={() => go(sample ? { name: 'studio', mediaId: sample.id } : { name: 'library' })}>{sample && <Mic size={17} aria-hidden />}{sample ? `Practice “${sample.title}”` : 'Go to the library'}</Button>
        </div>
      )}
      {(counts.learned > 0 || counts.learning > 0) && <p className="quiet review-counts">{plural(counts.learning, 'word')} on the way, {counts.learned} learned.</p>}
      <LoopedLines onStart={setChecks} />
    </main>
  )
}
