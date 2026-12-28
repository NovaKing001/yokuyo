import { Check, CircleHelp, Eye, X } from 'lucide-react'
import type { DictWord, WordAnswer, WordTryResult } from '@shared/types'
import { ago } from '@/lib/format'
import { heldText } from '@/lib/inlines'
import { useLastTry } from './tries'

const ICON = { right: Check, wrong: X, unsure: CircleHelp, none: Eye }
export const ANSWER_TEXT: Record<WordAnswer, string> = { right: 'Right', wrong: 'Different', unsure: 'Not clear', none: 'Not judged' }
export function AnswerMark({ answer, size = 18 }: { answer: WordAnswer; size?: number }) {
  const Icon = ICON[answer]
  return <span className={`answer-mark is-${answer}`}><Icon size={size} aria-hidden />{ANSWER_TEXT[answer]}</span>
}
export const placeName = (r: Pick<WordTryResult, 'where'>) => ({ alone: 'Alone', particle: <>With <span lang="ja">が</span></>, sentence: 'Sentence' })[r.where]

/** On the card of a word: how its accent went the last time. */
export function LastTry({ word }: { word: DictWord }) {
  const last = useLastTry(word)
  if (!last) return null
  return (
    <section className="last-try" aria-label="Last time in sentences">
      <p>{heldText(last.results)} <span className="quiet">Last tried {ago(last.at)}</span></p>
      <ul>{last.results.map((r, i) => <li key={i}><span className="quiet">{placeName(r)}</span><AnswerMark answer={r.answer} size={16} /></li>)}</ul>
    </section>
  )
}
