import { useEffect, useState } from 'react'
import { PenLine } from 'lucide-react'
import type { Cue, DictWord, LineText, WordEntry, WordRange } from '@shared/types'
import { Button, Dialog } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { engine } from '@/lib/engine'
import { moraPatterns, wordPatterns } from '@/lib/patterns'
import { cardOf } from '@/lib/review'
import { pickText } from '@/lib/wordgraph'
import { saveWord } from '@/review/due'
import { KnownPicker } from '@/known/KnownPicker'
import { formNames } from '@engine/text/forms'
import { usualParent } from '@shared/parents'
import { useApp } from '@/store/app'
import { DefineDialog } from './Define'
import { openOwn, ownWord } from './own'
import { WordCard } from './WordCard'
import { WordForm } from './WordForm'
import { lookable, wholeWord, wordPattern } from './words'

/** The word as it is said in this line, where other rules can move its fall: 食べる, but 食べます. */
function InLine({ text, range, entry }: { text: LineText; range: WordRange; entry: DictWord }) {
  const word = wordPatterns(text).find((w) => w.from === range.from && w.to === range.to)
  const colors = moraPatterns(text)
  const from = text.tokens[range.from].moraStart
  const to = text.tokens[range.to].moraStart + text.tokens[range.to].moraCount
  // nothing new when the line has the word just as the entry shows it
  if (!word || (pickText(text, range) === entry.word && word.pattern === wordPattern(entry))) return null
  return (
    <p className="word-here">
      <span className="quiet">In this line</span>
      <strong lang="ja">{pickText(text, range)}</strong>
      <span className="kana-marks" lang="ja">{text.morae.slice(from, to).map((m, i) => <span key={i} className={`${m.high ? 'hi' : ''} ${m.dropAfter ? 'drop' : ''} pat-${colors[from + i]}`}>{m.kana}</span>)}</span>
      <PatternName id={word.pattern} />
    </p>
  )
}

/** A word of the line that only the added dictionaries have. They give no reading of an inflected form, so that of the dictionary form is asked for. */
async function ownEntry(t: LineText['tokens'][number]): Promise<WordEntry | null> {
  const word = t.dictionaryForm ?? t.surface
  const found = await window.yokuyo.dictionaries.lookup([word], word === t.surface ? t.reading : '')
  const first = found.flatMap((f) => f.entries)[0]
  if (!first) return null
  return { word: ownWord({ word, kana: first.reading || (word === t.surface ? t.reading : '') }, found), others: [], sure: true }
}

/** The entry of a word in a line, and whether that is the word it is made from: 駆け回る for 駆け回れる, unless a dictionary explains that by itself. */
async function entryOf(t: LineText['tokens'][number]): Promise<{ entry: WordEntry | null; made: boolean }> {
  const word = t.dictionaryForm ?? t.surface
  const e = await engine.wordEntry({ surface: t.surface, lemma: t.dictionaryForm, reading: t.reading, pos: t.pos })
  if (e?.word.meaning) return { entry: e, made: false }
  const own = await ownEntry(t)
  if (own) return { entry: e ?? own, made: false }
  const base = usualParent(word)
  const made = base ? (await engine.wordEntry({ surface: base, lemma: base, reading: t.reading, pos: t.pos })) ?? (await ownEntry({ ...t, surface: base, dictionaryForm: base, reading: '' })) : null
  return made ? { entry: made, made: true } : { entry: e, made: false }
}

/** The entry with exactly this spelling, from the pitch accent dictionary or else from the added ones. */
export async function findExactly(word: string): Promise<WordEntry | null> {
  const e = await engine.wordEntry({ surface: word })
  if (e && [e.word.word, e.word.kana, ...(e.word.also ?? [])].includes(word)) return e
  const own = (await window.yokuyo.dictionaries.search(word, 5)).find((w) => w.word === word || w.kana === word)
  return own ? { word: await openOwn(own), others: [], sure: true } : null
}

/** The entry of a word picked in the subtitles. */
export function WordDialog({ mediaId, cue, text, pick, onClose }: { mediaId: string; cue: Cue; text: LineText; pick: WordRange; onClose: () => void }) {
  const fail = useApp((s) => s.fail)
  const toast = useApp((s) => s.toast)
  const [choices] = useState(() => lookable(text, pick))
  const [token, setToken] = useState(choices[0])
  const [entry, setEntry] = useState<WordEntry | null | undefined>()
  /** a word opened from the list of others is no longer the one in the line */
  const [away, setAway] = useState(false)
  /** the entry is that of the word it is made from */
  const [made, setMade] = useState(false)
  const [writing, setWriting] = useState(false)
  /** goes up when a definition may have been written, to look again */
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    setAway(false)
    const t = text.tokens[token]
    entryOf(t).then(({ entry: e, made }) => { if (live) { setEntry(e); setMade(made) } }, (e: unknown) => { fail(e); if (live) setEntry(null) })
    return () => { live = false }
  }, [text, token, fail, again])
  const open = (w: DictWord) => { engine.wordEntry({ surface: w.word, reading: w.kana }).then((e) => { setEntry(e ?? { word: w, others: [], sure: true }); setAway(true) }, fail) }
  /** a link in a definition leads to the word it names */
  const look = (word: string) => { findExactly(word).then((e) => { if (e) { setEntry(e); setAway(true) } else toast(`None of the dictionaries has “${word}”.`) }, fail) }

  const missing = text.tokens[token].dictionaryForm ?? text.tokens[token].surface
  const range = wholeWord(text, { from: token, to: token })
  const forms = [...(made ? ['potential'] : []), ...formNames(text.tokens, token, range.to)]
  const said = pickText(text, range)
  const card = cardOf(said, text.tokens.slice(range.from, range.to + 1).map((t) => t.reading).join(''))
  const save = { card, run: () => saveWord(card, { mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, range }) }
  return (
    <Dialog title="Dictionary" onClose={onClose} className="word-dialog">
      {choices.length > 1 && (
        <div className="word-choices" role="group" aria-label="Words">{choices.map((i) => <Button key={i} lang="ja" data-on={i === token} aria-pressed={i === token} onClick={() => setToken(i)}>{text.tokens[i].surface}</Button>)}</div>
      )}
      {entry === undefined ? <p className="quiet" role="status">Looking it up</p>
        : entry ? <WordCard word={entry.word} others={entry.others} sure={away || entry.sure} guess={!away && entry.guess} onOpen={open} onLook={look} save={away ? undefined : save} form={away ? undefined : text.tokens[token].dictionaryForm ?? text.tokens[token].surface}>{!away && <WordForm forms={forms} />}{!away && <InLine text={text} range={range} entry={entry.word} />}</WordCard>
          : (
            <div className="word-none">
              <p>The dictionary doesn’t have <span lang="ja">{missing}</span>. Names and new words are often missing.</p>
              <KnownPicker forms={[missing]} missing />
              <Button onClick={() => setWriting(true)}><PenLine size={17} aria-hidden />Write a definition</Button>
              {writing && <DefineDialog word={missing} kana={text.tokens[token].dictionaryForm ? '' : text.tokens[token].reading} onClose={() => { setWriting(false); setAgain((n) => n + 1) }} />}
            </div>
          )}
    </Dialog>
  )
}
