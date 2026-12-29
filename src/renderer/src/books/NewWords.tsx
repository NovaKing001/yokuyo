import { useEffect, useMemo, useRef, useState } from 'react'
import { SquareStack } from 'lucide-react'
import type { Book } from '@shared/books'
import type { WordEntry } from '@shared/types'
import { ankiReady, mineAll } from '@/anki/mine'
import { Button, Dialog } from '@/components/ui'
import { useGlosses } from '@/dictionary/own'
import { useKnownWords } from '@/known/marks'
import { engine, useAwake } from '@/lib/engine'
import { plural } from '@/lib/format'
import { EntryDialog } from '@/popup/PopupLayer'
import { ankiWordOf } from '@/popup/word'
import { useApp } from '@/store/app'
import { bookRequest } from './card'
import { missingFrom, savedWords, unmarked, useCoverage, type NewWord } from './count'
import { exampleOf } from './example'

const SHOW = 16
/** Words that are looked up to find so many; the dictionary doesn't have all of them. */
const LOOK = 48
interface Row { word: NewWord; entry: WordEntry }

/** With its reading and kind, which tell 人 from the 人 of 日本人. */
async function entryOf(form: string): Promise<WordEntry | null> {
  const [t, more] = (await engine.analyzeText(form)).tokens
  return engine.wordEntry({ surface: form, lemma: form, ...(t && !more ? { reading: t.reading, pos: t.pos } : {}) })
}
/** The most frequent words without a level that the dictionary has. */
async function look(id: string, had: Map<string, WordEntry | null>): Promise<Row[]> {
  const [words, levels] = [await savedWords(id), useKnownWords.getState().words]
  if (!words || !levels) return []
  const out: Row[] = []
  for (const word of unmarked(words, levels, await missingFrom(words)).slice(0, LOOK)) {
    let entry = had.get(word.form)
    if (entry === undefined) had.set(word.form, (entry = await entryOf(word.form)))
    if (entry && out.push({ word, entry }) >= SHOW) break
  }
  return out
}

function Cards({ book, rows, onClose }: { book: Book; rows: Row[]; onClose: () => void }) {
  const [out, setOut] = useState<Set<string>>(new Set())
  const [at, setAt] = useState<number | null>(null)
  const open = useRef(true)
  useAwake()
  useEffect(() => { open.current = true; return () => void (open.current = false) }, [])
  const list = rows.filter((r) => !out.has(r.word.form))
  const make = async () => {
    if (!ankiReady()) return
    if (!useApp.getState().voice) await useApp.getState().refreshVoice()
    await mineAll(list.length, async (i) => {
      const { word, entry } = list[i]
      const example = await exampleOf(book, word)
      return example && bookRequest(book, example.said, ankiWordOf(entry.word, example.at), example.line)
    }, (i) => { if (open.current) setAt(i); return open.current })
    if (open.current) onClose()
  }
  const flip = (form: string) => { const next = new Set(out); if (!next.delete(form)) next.add(form); setOut(next) }
  return (
    <Dialog title="Make Anki cards" onClose={onClose} footer={
      <>
        <Button variant="plain" disabled={at !== null} onClick={() => setOut(list.length ? new Set(rows.map((r) => r.word.form)) : new Set())}>{list.length ? 'Choose none' : 'Choose all'}</Button>
        <Button onClick={onClose}>{at === null ? 'Cancel' : 'Stop'}</Button>
        <Button variant="solid" data-autofocus disabled={!list.length || at !== null} onClick={() => void make()}>{at === null ? `Make ${plural(list.length, 'card')}` : `Card ${at + 1} of ${list.length}`}</Button>
      </>
    }>
      <p>Each card gets its word and a sentence from the book. Leave out the words you don’t want.</p>
      <ul className="new-cards">
        {rows.map(({ word, entry }) => (
          <li key={word.form}><label className="check"><input type="checkbox" checked={!out.has(word.form)} disabled={at !== null} onChange={() => flip(word.form)} /><span lang="ja"><strong>{word.form}</strong> {entry.word.kana !== word.form && entry.word.kana}</span></label></li>
        ))}
      </ul>
    </Dialog>
  )
}

/** The words without a level that come up most, with cards for Anki. */
export function NewWords({ book }: { book: Book }) {
  const on = useApp((s) => s.settings.knownWords)
  // A new object after every count and every mark.
  const counted = useCoverage(book.id, on)
  const [rows, setRows] = useState<Row[]>([])
  const [entry, setEntry] = useState<WordEntry | null>(null)
  const [cards, setCards] = useState(false)
  const had = useMemo(() => ({ id: book.id, entries: new Map<string, WordEntry | null>() }), [book.id])
  useEffect(() => {
    if (!on || !counted) return
    let live = true
    look(had.id, had.entries).then((r) => { if (live) setRows(r) }, useApp.getState().fail)
    return () => { live = false }
  }, [on, counted, had])
  const words = useMemo(() => rows.map((r) => r.entry.word), [rows])
  const gloss = useGlosses(words)
  if (!on || !rows.length) return null
  return (
    <section className="new-words">
      <header><h2>New words that come up most</h2><Button onClick={() => setCards(true)}><SquareStack size={17} aria-hidden />Make Anki cards</Button></header>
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
      {cards && <Cards book={book} rows={rows} onClose={() => setCards(false)} />}
    </section>
  )
}
