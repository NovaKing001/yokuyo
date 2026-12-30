import type { Book } from '@shared/books'
import { Button } from '@/components/ui'
import { useApp } from '@/store/app'
import { countAgain, useCounts, useCoverage, type Coverage as Known } from './count'

export { NewWords } from './NewWords'

/** Whole percent that add up. 100 is only said when it is true. */
export function percents({ known, learning }: Pick<Known, 'known' | 'learning'>): { known: number; learning: number; rest: number } {
  const k = Math.floor(known * 100 + 1e-9)
  const l = Math.min(100 - k, Math.round(learning * 100))
  return { known: k, learning: l, rest: 100 - k - l }
}
const Bar = ({ of }: { of: Known }) => <span className="cover-bar" aria-hidden><i style={{ width: `${of.known * 100}%` }} /><i style={{ width: `${of.learning * 100}%` }} /></span>

/** How much of a book the learner knows. `line`: a sentence and a thin bar, for a cover or the page; `full`: with all its numbers. */
export function Coverage({ book, size }: { book: Book; size: 'short' | 'line' | 'full' }) {
  const on = useApp((s) => s.settings.knownWords)
  const set = useApp((s) => s.set)
  const of = useCoverage(book.id, on)
  const busy = useCounts((s) => (s.busy?.id === book.id ? Math.floor(s.busy.done * 100) : null))
  const failed = useCounts((s) => s.failed[book.id])
  if (!on) {
    // The line stands inside a button, where another one has no place.
    if (size !== 'full') return null
    return <div className="book-known-full"><div className="row"><span className="quiet">With Known words on, you see how many of its words you know.</span><Button onClick={() => void set({ knownWords: true })}>Turn on Known words</Button></div></div>
  }
  if (!of) {
    if (size !== 'full') return null
    return (
      <div className="book-known-full">
        {failed ? <div className="row"><span role="alert">The words of this book couldn’t be counted. {failed}</span><Button onClick={() => countAgain(book.id)}>Try again</Button></div>
          : <span className="quiet" role="status">Counting the words of this book{busy === null ? '' : `, ${busy}%`}</span>}
      </div>
    )
  }
  if (!of.words) return null
  const p = percents(of)
  if (size !== 'full') return <span className="book-known">{size === 'short' ? `You know ${p.known}%` : `You know ${p.known}% of the words as you read`}<Bar of={of} /></span>
  return (
    <div className="book-known-full">
      <strong>You know {p.known}% of the words as you read</strong>
      <Bar of={of} />
      <ul className="book-known-nums">
        <li><b>{p.known}%</b>Known</li>
        <li><b>{p.learning}%</b>Still learning</li>
        <li><b>{p.rest}%</b>Not marked yet</li>
        <li><b>{Math.floor((of.differentKnown / of.different) * 100)}%</b>of the {of.different.toLocaleString('en')} different words</li>
      </ul>
      <p className="quiet">Particles, numbers, names and ignored words are left out. Words you know but never marked count as not marked, so the real number may be higher.</p>
    </div>
  )
}
