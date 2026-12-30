import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Pause, RefreshCw, SquareStack, Volume2 } from 'lucide-react'
import { knownName } from '@shared/known'
import type { WordEntry } from '@shared/types'
import { MOST_CARDS, mineAll } from '@/anki/mine'
import type { NewWord } from '@/books/count'
import { Button, Dialog, IconButton, Progress, Segmented, Select } from '@/components/ui'
import { useGlosses } from '@/dictionary/own'
import { useKnownWords } from '@/known/marks'
import { useAwake } from '@/lib/engine'
import { message, plural } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { ankiWordOf } from '@/popup/word'
import { useApp } from '@/store/app'
import { entryOf, toLearn } from './list'
import type { Example, WordSource } from './source'

/** Rows that are drawn at once; more come when the end is near. */
const ROWS = 60
/** Sentences to choose from for one word. */
const SENTENCES = 8
const FIRST = [10, 20, 50, 100, MOST_CARDS]
const app = useApp.getState

/** What the card of a word will have: its sentence, and the sound and picture that go with it. */
function CardLook({ source, word, entry, example, choose }: { source: WordSource; word: NewWord; entry: WordEntry; example?: Example; choose: (e: Example) => void }) {
  const [list, setList] = useState<Example[] | null>(null)
  const [look, setLook] = useState<{ of: Example; audio?: string; picture?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const sound = useRef<HTMLAudioElement>(null)
  const voice = useApp((s) => s.voice?.installed)
  const now = list?.find((e) => e.text === example?.text) ?? list?.[0]
  const latest = useRef(now)
  latest.current = now
  useEffect(() => {
    let live = true
    source.examples(word, SENTENCES).then((l) => { if (live) setList(l) }, (e: unknown) => { if (live) setList([]); app().fail(e) })
    return () => { live = false }
  }, [source, word])
  const preview = async (e: Example) => {
    const made = await window.yokuyo.anki.preview(await e.request(ankiWordOf(entry.word, e.at)))
    if (latest.current === e) setLook({ of: e, ...made })
    return made
  }
  const video = source.kind === 'video'
  // The voice takes a moment for each sentence, so it only speaks when asked.
  useEffect(() => { if (video && now) preview(now).catch((e: unknown) => { if (latest.current === now) setLook({ of: now }); app().fail(e) }) }, [video, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const made = look?.of === now ? look : null
  const hear = async () => {
    const a = sound.current
    if (!a || !now) return
    if (!a.paused) return a.pause()
    setBusy(true)
    try {
      const src = made?.audio ?? (await preview(now)).audio
      if (!src) return app().toast('There is no sound for this sentence.')
      if (latest.current !== now || !a.isConnected) return
      a.src = src
      await a.play()
    } catch (e) { if ((e as Error).name !== 'AbortError') app().fail(e) } finally { setBusy(false) }
  }
  if (!list) return <div className="learn-more" aria-busy="true"><span className="quiet">Looking for a sentence</span></div>
  if (!now) return <div className="learn-more"><span className="quiet">No sentence was found for this word, so it gets no card.</span></div>
  const [from, to] = now.at
  return (
    <div className={`learn-more ${video ? 'has-picture' : ''}`}>
      {video && (made?.picture ? <img src={made.picture} alt="Picture for the card" /> : <div className="card-blank">{made ? 'No picture' : 'Loading'}</div>)}
      <div>
        <p className="learn-said" lang="ja">{now.text.slice(0, from)}<b>{now.text.slice(from, to)}</b>{now.text.slice(to)}</p>
        {now.translation && <p className="quiet">{now.translation}</p>}
        <div className="row">
          {(video || voice) && <Button disabled={busy || (video && !made?.audio)} onClick={() => void hear()}>{playing ? <Pause size={17} aria-hidden /> : <Volume2 size={17} aria-hidden />}{playing ? 'Stop' : 'Hear it'}</Button>}
          {list.length > 1 && <Button variant="plain" onClick={() => { sound.current?.pause(); choose(list[(list.indexOf(now) + 1) % list.length]) }}><RefreshCw size={16} aria-hidden />Another sentence</Button>}
          {list.length > 1 && <span className="quiet">{list.indexOf(now) + 1} of {list.length}</span>}
        </div>
        <audio ref={sound} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      </div>
    </div>
  )
}

/** Every word to learn of a video or a book, the most common first, to make cards of in one go. `read`: what was read of a book so far. */
export function MakeCards({ sources, onClose }: { sources: { all: WordSource; read?: WordSource }; onClose: () => void }) {
  const [part, setPart] = useState<'read' | 'all'>(sources.read ? 'read' : 'all')
  const source = (part === 'read' && sources.read) || sources.all
  const [words, setWords] = useState<NewWord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [counted, setCounted] = useState(0)
  const [kept, keep] = useLocal('yokuyo.cards.first', 20)
  const [none, setNone] = useState(false)
  /** Ticked or not by hand, whatever its place in the list */
  const [byHand, setByHand] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const [entries, setEntries] = useState<ReadonlyMap<string, WordEntry>>(new Map())
  const [chosen, setChosen] = useState<ReadonlyMap<string, Example>>(new Map())
  const [open, setOpen] = useState<string | null>(null)
  const [rows, setRows] = useState(ROWS)
  const [at, setAt] = useState<{ card: number; of: number } | null>(null)
  const names = useApp((s) => s.settings.knownNames)
  const here = useRef(true)
  const end = useRef<HTMLLIElement>(null)
  const box = useRef<HTMLUListElement>(null)
  useAwake()
  useEffect(() => { here.current = true; if (!app().voice) void app().refreshVoice(); return () => void (here.current = false) }, [])

  useEffect(() => {
    let live = true
    setWords(null); setError(null); setCounted(0); setByHand(new Map()); setChosen(new Map()); setOpen(null); setRows(ROWS)
    source.words((done) => { if (live) setCounted(done); return live }).then((w) => w && toLearn(w, true)).then((l) => { if (live) setWords(l || []) }, (e: unknown) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [source])

  const list = useMemo(() => (words ?? []).filter((w) => !gone.has(w.form)), [words, gone])
  const all = list.length <= MOST_CARDS
  const sizes = FIRST.filter((n) => n < list.length)
  const first = none ? 0 : kept < list.length ? kept : all ? list.length : MOST_CARDS
  const ticked = (w: NewWord, i: number) => byHand.get(w.form) ?? i < first
  const picked = list.filter(ticked)
  const count = Math.min(picked.length, MOST_CARDS)

  const shown = useMemo(() => list.slice(0, rows), [list, rows])
  useEffect(() => {
    let live = true
    void (async () => {
      let some = new Map<string, WordEntry>()
      const odd: string[] = []
      const put = () => { if (live && some.size) { const add = some; setEntries((had) => new Map([...had, ...add])) } some = new Map() }
      for (const { form } of shown) {
        if (!live) return
        if (entries.has(form)) continue
        const entry = await entryOf(form)
        if (entry) some.set(form, entry); else odd.push(form)
        if (some.size >= 15) put()
      }
      put()
      if (live && odd.length) setGone((had) => new Set([...had, ...odd]))
    })().catch(app().fail)
    return () => { live = false }
    // What was looked up meanwhile starts nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
  const more = shown.length < list.length
  useEffect(() => {
    if (!more || !end.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setRows((n) => n + ROWS) }, { root: box.current, rootMargin: '600px 0px' })
    io.observe(end.current)
    return () => io.disconnect()
  }, [more, rows])
  const known = useMemo(() => shown.flatMap((w) => entries.get(w.form)?.word ?? []), [shown, entries])
  const gloss = useGlosses(known)

  // ───────── words that are known already ─────────
  const marked = useRef<{ form: string; before: Parameters<typeof window.yokuyo.known.mark>[1]; toast?: number }[]>([])
  const say = () => {
    const last = marked.current.at(-1)
    if (!last) return
    app().toast(`Marked ${last.form} as “${knownName(app().settings.knownNames, 5)}”`, 'good', { label: 'Undo', run: () => void takeBack().catch(app().fail) })
    last.toast = app().toasts.at(-1)?.id
  }
  const hush = () => { const t = marked.current.at(-1)?.toast; if (t !== undefined) app().dismissToast(t) }
  const takeBack = async () => {
    const last = marked.current.pop()
    if (!last) return
    await window.yokuyo.known.mark(last.form, last.before)
    setGone((had) => { const next = new Set(had); next.delete(last.form); return next })
    say() // the one before it can be taken back too
  }
  const markKnown = async (form: string) => {
    try {
      const before = useKnownWords.getState().words?.own[form] ?? null
      await window.yokuyo.known.mark(form, 5)
      hush()
      marked.current.push({ form, before })
      setGone((had) => new Set([...had, form]))
      say()
    } catch (e) { app().fail(e) }
  }

  const make = async () => {
    const todo = picked.slice(0, MOST_CARDS)
    hush()
    setOpen(null)
    await mineAll(todo.length, async (i) => {
      const word = todo[i]
      const entry = entries.get(word.form) ?? (await entryOf(word.form))
      const example = entry && (chosen.get(word.form) ?? (await source.examples(word, 1))[0])
      return example ? example.request(ankiWordOf(entry.word, example.at)) : null
    }, (i) => { if (here.current) setAt({ card: i + 1, of: todo.length }); return here.current })
    if (here.current) onClose()
  }

  const busy = !!at
  return (
    <Dialog title="Make Anki cards" className="learn" onClose={onClose} footer={busy ? <Button data-stop onClick={onClose}>Stop</Button> : (
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="solid" data-autofocus disabled={!count} onClick={() => void make()}><SquareStack size={17} aria-hidden />{count ? `Make ${plural(count, 'card')}` : 'Make cards'}</Button>
      </>
    )}>
      {at ? <div className="learn-busy" role="status"><strong>Card {at.card} of {at.of}</strong><Progress value={(at.card - 1) / at.of} label="Making the cards" /></div> : (
        <>
          {sources.read && <div className="learn-part"><Segmented label="Which words" value={part} options={[{ value: 'read', label: 'What I’ve read' }, { value: 'all', label: 'Whole book' }]} onChange={setPart} /></div>}
          {list.length > 0 && (
            <div className="learn-first">
              {sizes.length > 0 ? (
                <>
                  <span>{first === list.length ? 'Choose' : 'Choose the first'}</span>
                  <Select hideLabel label="How many of the most common words" value={first === list.length ? 'all' : String(first)} onChange={(v) => { setByHand(new Map()); setNone(false); keep(v === 'all' ? MOST_CARDS : +v) }}
                    options={[...(none ? [{ value: '0', label: '0' }] : []), ...sizes.map((n) => ({ value: String(n), label: String(n) })), ...(all ? [{ value: 'all', label: 'all' }] : [])]} />
                  <span>of {plural(list.length, 'word')} to learn, most common first</span>
                </>
              ) : <span>{plural(list.length, 'word')} to learn, most common first</span>}
              <Button variant="plain" disabled={!picked.length && sizes.length > 0} onClick={() => { setByHand(new Map()); setNone(picked.length > 0) }}>{picked.length || sizes.length ? 'Choose none' : 'Choose all'}</Button>
            </div>
          )}
        </>
      )}
      {error ? <p role="alert" className="is-error">{error}</p> : !words ? <div className="learn-busy" role="status"><span className="quiet">Counting the words</span><Progress value={counted || undefined} label="Counting the words" /></div>
        : !list.length ? <p>Every word here has a status or a card already.</p> : (
          <ul className="learn-list" ref={box} inert={busy} tabIndex={-1}>
            {shown.map((w, i) => {
              const entry = entries.get(w.form)
              const wide = open === w.form
              return (
                <li key={w.form} className={ticked(w, i) ? '' : 'is-off'}>
                  <div className="learn-row">
                    <label>
                      <input type="checkbox" checked={ticked(w, i)} onChange={(e) => setByHand(new Map([...byHand, [w.form, e.target.checked]]))} />
                      <b lang="ja">{w.form}</b>
                      <span className="quiet" lang="ja">{entry && entry.word.kana !== w.form && entry.word.kana}</span>
                      <span className="learn-mean">{entry && gloss(entry.word)}</span>
                      <span className="quiet learn-times">{plural(w.count, 'time')}</span>
                    </label>
                    <Button variant="plain" aria-label={`Mark ${w.form} as “${knownName(names, 5)}”`} onClick={() => void markKnown(w.form)}>Mark as “{knownName(names, 5)}”</Button>
                    <IconButton label={wide ? 'Hide the card' : 'Show the card'} aria-expanded={wide} disabled={!entry} onClick={() => setOpen(wide ? null : w.form)}><ChevronDown size={18} /></IconButton>
                  </div>
                  {wide && entry && <CardLook source={source} word={w} entry={entry} example={chosen.get(w.form)} choose={(e) => setChosen(new Map([...chosen, [w.form, e]]))} />}
                </li>
              )
            })}
            {more && <li ref={end} aria-hidden className="learn-end" />}
          </ul>
        )}
    </Dialog>
  )
}
