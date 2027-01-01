import { useEffect, useMemo, useState } from 'react'
import { SquareStack } from 'lucide-react'
import type { Book } from '@shared/books'
import type { KnownLevel, WordEntry } from '@shared/types'
import { ankiReady, useMining } from '@/anki/mine'
import { Button } from '@/components/ui'
import { useGlosses } from '@/dictionary/own'
import { entryOf, LISTED, ticks, toLearn } from '@/learn/list'
import { MakeCards } from '@/learn/MakeCards'
import { bookSource } from '@/learn/source'
import { plural } from '@/lib/format'
import { EntryDialog } from '@/popup/PopupLayer'
import { useApp } from '@/store/app'
import { savedWords, useCoverage, type NewWord } from './count'

const SHOW = 16
interface Row { word: NewWord; entry: WordEntry }

/** The first words to learn, with their entries. `all`: how many there are with those of statuses that aren't ticked */
async function look(id: string, had: Map<string, WordEntry | null>, levels: KnownLevel[]): Promise<{ rows: Row[]; all: number }> {
  const words = await savedWords(id)
  const all = (words && (await toLearn(words, false, LISTED))) ?? []
  const out: Row[] = []
  for (const word of all.filter((w) => levels.includes(w.level))) {
    let entry = had.get(word.form)
    if (entry === undefined) had.set(word.form, (entry = await entryOf(word.form)))
    if (entry && out.push({ word, entry }) >= SHOW) break
  }
  return { rows: out, all: all.length }
}

/** The words without a status or a card that come up most, with cards for Anki. */
export function NewWords({ book }: { book: Book }) {
  const on = useApp((s) => s.settings.knownWords)
  // A new object after every count and every mark.
  const counted = useCoverage(book.id, on)
  const levels = useApp((s) => s.settings.cardLevels)
  const [{ rows, all }, setRows] = useState<{ rows: Row[]; all: number }>({ rows: [], all: 0 })
  const [entry, setEntry] = useState<WordEntry | null>(null)
  const [cards, setCards] = useState(false)
  const changes = useMining((s) => s.changes)
  const waiting = useMining((s) => s.waiting)
  const had = useMemo(() => ({ id: book.id, entries: new Map<string, WordEntry | null>() }), [book.id])
  useEffect(() => {
    if (!on || !counted) return
    let live = true
    look(had.id, had.entries, ticks(levels)).then((r) => { if (live) setRows(r) }, useApp.getState().fail)
    return () => { live = false }
  }, [on, counted, had, changes, waiting, levels])
  // What was read is the first choice, for a book that isn't finished.
  const begun = !!book.place && book.progress > 0 && !book.finished
  const sources = useMemo(() => ({ all: bookSource(book, false), ...(begun ? { read: bookSource(book, true) } : {}) }), [book, begun])
  const words = useMemo(() => rows.map((r) => r.entry.word), [rows])
  const gloss = useGlosses(words)
  if (!on || !all) return null
  return (
    <><section className="new-words">
      <header><h2>Words to learn</h2><Button onClick={() => { if (ankiReady()) setCards(true) }}><SquareStack size={17} aria-hidden />Make Anki cards</Button></header>
      {!rows.length && <p className="quiet">No word has one of the statuses you make cards from. Press Make Anki cards to choose others.</p>}
      <ul>
        {rows.map(({ word, entry: e }) => (
          <li key={word.form}>
            <button type="button" onClick={() => setEntry(e)}>
              <b lang="ja">{word.form}</b><span className="quiet" lang="ja">{e.word.kana !== word.form && e.word.kana}</span><span className="new-word-mean">{gloss(e.word)}</span><span className="quiet">{plural(word.count, 'time')}</span>
            </button>
          </li>
        ))}
      </ul>
      {entry && <EntryDialog entry={entry} onClose={() => setEntry(null)} />}
    </section>
    {cards && <MakeCards sources={sources} onClose={() => setCards(false)} />}</>
  )
}
