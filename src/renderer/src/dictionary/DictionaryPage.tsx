import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { DictWord, OwnWord, WordEntry } from '@shared/types'
import { PatternName } from '@/components/PatternName'
import { Button, IconButton } from '@/components/ui'
import { toHira } from '@engine/text/kana'
import { engine } from '@/lib/engine'
import { useLocal } from '@/lib/hooks'
import { useShortcuts } from '@/lib/shortcuts'
import { message } from '@/lib/format'
import { PATTERNS, type PatternId } from '@/lib/patterns'
import { savedPlaces } from '@/lib/review'
import { refreshReview, useReview } from '@/review/due'
import { useApp } from '@/store/app'
import { DefineDialog } from './Define'
import { KanaMarks } from './KanaMarks'
import { openOwn, ownInUse, ownWord, spellingsOf, useGlosses } from './own'
import { WordCard } from './WordCard'
import { findExactly } from './WordDialog'
import { cardOfWord, wordKey } from './words'

const STEP = 60

/** What the added dictionaries have on top. When the list above was cut off (`exact` is set), only the very word that was asked for is certain to be new. */
function onlyOwn(words: DictWord[], more: OwnWord[], exact: string): DictWord[] {
  const there = new Set(words.flatMap((w) => spellingsOf(w)))
  const sounds = new Set(words.map((w) => toHira(w.kana)))
  return more.filter((w) => !there.has(w.word) && !(w.word === w.kana && sounds.has(toHira(w.kana))) && (!exact || w.word === exact)).map((w) => ownWord(w))
}

export function DictionaryPage({ word }: { word?: DictWord }) {
  const { fail, go, dictionaries } = useApp()
  const [text, setText] = useLocal('yokuyo.lookup', '')
  const [pattern, setPattern] = useState<PatternId | null>(null)
  const [limit, setLimit] = useState(STEP)
  const [found, setFound] = useState<{ text: string; words: DictWord[]; /** words that only the added dictionaries have */ own: DictWord[]; /** one of them is exactly what was asked for */ ownFirst: boolean } | null>(null)
  const [error, setError] = useState('')
  const [writing, setWriting] = useState('')
  const [entry, setEntry] = useState<WordEntry | null>(null)
  const box = useRef<HTMLInputElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const log = useReview((s) => s.log)
  const saved = useMemo(() => savedPlaces(log), [log])
  const query = text.trim()
  const using = ownInUse(dictionaries)
  const addOwn = () => go({ name: 'settings', section: 'dictionaries' })
  const listed = useMemo(() => (found ? [...found.words, ...found.own] : []), [found])
  const gloss = useGlosses(listed)
  /** a word the learner clicked stays open while the list below changes */
  const chosen = useRef(!!word)

  useEffect(() => { refreshReview().catch(fail) }, [fail])
  const show = (w: DictWord) => engine.wordEntry({ surface: w.word, reading: w.kana }).then((e) => {
    setEntry(e ?? { word: w, others: [], sure: true })
    detail.current?.scrollTo({ top: 0 })
  }, fail)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (word) void show(word) }, [])
  const showOwn = (w: DictWord) => openOwn(w).then((word) => { setEntry({ word, others: [], sure: true }); detail.current?.scrollTo({ top: 0 }) }, fail)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      Promise.all([engine.searchWords({ text: query, pattern: pattern ?? undefined, limit }), using && query && !pattern ? window.yokuyo.dictionaries.search(query, limit).catch((): OwnWord[] => []) : []]).then(([words, more]) => {
        if (!live) return
        const own = onlyOwn(words, more, words.length < limit ? '' : query)
        setError('')
        // 推し活 leads to 推す when only the added dictionaries have it, and then theirs is the better answer.
        const ownFirst = own.some((w) => w.word === query) && !words.some((w) => spellingsOf(w).includes(query))
        setFound({ text: query, words, own, ownFirst })
        if (chosen.current) return
        if (words[0] && !ownFirst) void show(words[0])
        else if (own[0]) void showOwn(own.find((w) => w.word === query) ?? own[0])
        else setEntry(null)
      }, (e: unknown) => live && setError(message(e)))
    }, found ? 120 : 0)
    return () => { live = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pattern, limit, dictionaries])
  useShortcuts('dictionary', { search: () => box.current?.select() })

  const search = (v: string) => { chosen.current = false; setLimit(STEP); setText(v) }
  const open = (w: DictWord) => { chosen.current = true; void show(w) }
  const look = (word: string) => {
    findExactly(word).then((e) => {
      if (!e) return search(word)
      chosen.current = true
      setEntry(e)
      detail.current?.scrollTo({ top: 0 })
    }, fail)
  }
  const row = (w: DictWord, onClick: () => void) => (
    <li key={wordKey(w)}>
      <button type="button" aria-current={!!entry && wordKey(entry.word) === wordKey(w)} onClick={onClick}>
        <strong lang="ja">{w.word}</strong><KanaMarks word={w} /><span className="dict-meaning">{gloss(w)}</span>
        {saved.has(cardOfWord(w)) && <span className="dict-saved">Saved</span>}
      </button>
    </li>
  )
  const ownList = found && found.own.length > 0 && (
    <><h2 className="dict-own">Only in your own dictionaries</h2><ul>{found.own.map((w) => row(w, () => { chosen.current = true; void showOwn(w) }))}</ul></>
  )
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
            : !found ? <p className="quiet" role="status">Opening the dictionary</p> : (found.words.length || found.own.length ? (
              <>
                {found.ownFirst && ownList}
                {found.words.length > 0 && <><h2>{found.text ? <span className={found.ownFirst ? undefined : 'sr-only'}>{found.ownFirst ? 'Similar words' : 'Results'}</span> : 'Common words'}</h2><ul>{found.words.map((w) => row(w, () => open(w)))}</ul></>}
                {found.words.length >= limit && <Button variant="plain" onClick={() => { chosen.current = true; setLimit(limit + 2 * STEP) }}>Show more</Button>}
                {!found.ownFirst && ownList}
              </>
            ) : <p className="dict-none">{pattern ? <>No {pattern} word fits “{found.text}”. <Button variant="plain" onClick={() => setPattern(null)}>Look in all patterns</Button></> : <>The dictionary doesn’t have “{found.text}”. Names and new words are often missing. <Button variant="plain" onClick={() => setWriting(found.text)}>Write a definition for it</Button>{!using && <> <Button variant="plain" onClick={addOwn}>Add a dictionary of your own</Button></>}</>}</p>)}
        </section>
        <div className="dict-detail" ref={detail}>{entry && <WordCard word={entry.word} others={entry.others} onOpen={open} onLook={look} />}</div>
      </div>
      {writing && <DefineDialog word={writing} kana="" onClose={() => setWriting('')} />}
      <p className="credits quiet">Tokyo pitch accents: Kanjium (CC BY-SA 4.0). Meanings: JMdict by the <button type="button" className="text-link" onClick={() => window.yokuyo.openExternal('https://www.edrdg.org/')}>Electronic Dictionary Research and Development Group</button> (CC BY-SA 4.0). Recordings: Kanji alive, WaniKani. <button type="button" className="text-link" onClick={addOwn}>{using ? 'Your dictionaries' : 'Add a dictionary of your own'}</button></p>
    </main>
  )
}
