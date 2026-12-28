import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { DictWord, WordEntry } from '@shared/types'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton } from '@/components/ui'
import { engine } from '@/lib/engine'
import { dialogOpen, isTyping, useLocal } from '@/lib/hooks'
import { message } from '@/lib/format'
import { PATTERNS, type PatternId } from '@/lib/patterns'
import { savedPlaces } from '@/lib/review'
import { refreshReview, useReview } from '@/review/due'
import { useApp } from '@/store/app'
import { KanaMarks, WordCard } from './WordCard'
import { cardOfWord, wordKey } from './words'

const STEP = 60

export function DictionaryPage() {
  const fail = useApp((s) => s.fail)
  const [text, setText] = useLocal('yokuyo.lookup', '')
  const [pattern, setPattern] = useState<PatternId | null>(null)
  const [limit, setLimit] = useState(STEP)
  const [found, setFound] = useState<{ text: string; words: DictWord[] } | null>(null)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState<WordEntry | null>(null)
  const box = useRef<HTMLInputElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const log = useReview((s) => s.log)
  const saved = useMemo(() => savedPlaces(log), [log])
  const query = text.trim()
  /** a word the learner clicked stays open while the list below changes */
  const chosen = useRef(false)

  useEffect(() => { refreshReview().catch(fail) }, [fail])
  const show = (w: DictWord) => engine.wordEntry({ surface: w.word, reading: w.kana }).then((e) => {
    setEntry(e ?? { word: w, others: [], sure: true })
    detail.current?.scrollTo({ top: 0 })
  }, fail)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      engine.searchWords({ text: query, pattern: pattern ?? undefined, limit }).then((words) => {
        if (!live) return
        setError('')
        setFound({ text: query, words })
        if (chosen.current) return
        if (words[0]) void show(words[0])
        else setEntry(null)
      }, (e: unknown) => live && setError(message(e)))
    }, found ? 120 : 0)
    return () => { live = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pattern, limit])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || isTyping(e.target) || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      box.current?.select()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const search = (v: string) => { chosen.current = false; setLimit(STEP); setText(v) }
  const open = (w: DictWord) => { chosen.current = true; void show(w) }
  return (
    <main className="page dictionary-page" aria-busy={!found && !error}>
      <div className="dict-top">
        <h1>Dictionary</h1>
        <label className="search dict-search"><Search size={20} aria-hidden /><span className="sr-only">Look up a word</span>
          <input ref={box} type="search" autoFocus spellCheck={false} value={text} placeholder="橋, はし, hashi or bridge" onChange={(e) => search(e.target.value)} />
          {text && <IconButton label="Clear" onClick={() => { search(''); box.current?.focus() }}><X size={18} /></IconButton>}
        </label>
        <div className="dict-patterns" role="group" aria-label="Pitch pattern">
          <button type="button" aria-pressed={!pattern} onClick={() => { chosen.current = false; setLimit(STEP); setPattern(null) }}>All patterns</button>
          {PATTERNS.map((p) => <button key={p.id} type="button" aria-pressed={pattern === p.id} onClick={() => { chosen.current = false; setLimit(STEP); setPattern(pattern === p.id ? null : p.id) }}><PatternName id={p.id} /></button>)}
        </div>
      </div>
      <div className="dict-body">
        <section className="dict-list" aria-label="Words">
          {error ? <p role="alert" className="is-error">The dictionary could not be opened. {error}</p>
            : !found ? <p className="quiet" role="status">Opening the dictionary</p> : (found.words.length ? (
              <>
                <h2>{found.text ? <span className="sr-only">Results</span> : 'Common words'}</h2>
                <ul>
                  {found.words.map((w) => (
                    <li key={wordKey(w)}>
                      <button type="button" aria-current={!!entry && wordKey(entry.word) === wordKey(w)} onClick={() => open(w)}>
                        <strong lang="ja">{w.word}</strong><KanaMarks word={w} /><span className="dict-meaning">{w.meaning}</span>
                        {saved.has(cardOfWord(w)) && <span className="dict-saved">Saved</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                {found.words.length >= limit && <Button variant="plain" onClick={() => { chosen.current = true; setLimit(limit + 2 * STEP) }}>Show more</Button>}
              </>
            ) : <p className="dict-none">{pattern ? <>No {pattern} word fits “{found.text}”. <Button variant="plain" onClick={() => setPattern(null)}>Look in all patterns</Button></> : <>The dictionary doesn’t have “{found.text}”. Names and new words are often missing.</>}</p>)}
        </section>
        <div className="dict-detail" ref={detail}>{entry && <WordCard word={entry.word} others={entry.others} onOpen={open} />}</div>
      </div>
      <p className="credits quiet">Tokyo pitch accents: Kanjium (CC BY-SA 4.0). Meanings: JMdict by the <button type="button" className="text-link" onClick={() => window.yokuyo.openExternal('https://www.edrdg.org/')}>Electronic Dictionary Research and Development Group</button> (CC BY-SA 4.0). Recordings: Kanji alive, WaniKani.</p>
    </main>
  )
}
