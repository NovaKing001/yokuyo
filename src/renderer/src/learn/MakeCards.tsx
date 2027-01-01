import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ImageOff, Images, Pause, Play, RefreshCw, SquareStack, Volume2 } from 'lucide-react'
import { knownName } from '@shared/known'
import { markersIn, readMarker } from '@shared/anki'
import type { AnkiMeaning, AnkiPicture, AnkiRequest, Dictionary, KnownLevel, WordEntry } from '@shared/types'
import { MOST_CARDS, mineAll } from '@/anki/mine'
import type { NewWord } from '@/books/count'
import { Button, Dialog, IconButton, Progress, Segmented, Select } from '@/components/ui'
import { useGlosses } from '@/dictionary/own'
import { useKnownWords } from '@/known/marks'
import { useAwake } from '@/lib/engine'
import { clock, message, plural } from '@/lib/format'
import { useLocal } from '@/lib/hooks'
import { markOf } from '@/lib/known'
import { ankiWordOf } from '@/popup/word'
import { useApp } from '@/store/app'
import { aloneIn, type Scanned } from './alone'
import { AloneMenu, dictionaryIn, LookMenu, StatusMenu, ThenMenu } from './Choices'
import { entryOf, LISTED, ticks, toLearn } from './list'
import type { Example, WordSource } from './source'

/** Rows that are drawn at once; more come when the end is near. */
const ROWS = 60
/** Sentences to choose from for one word. */
const SENTENCES = 8
const FIRST = [10, 20, 50, 100, MOST_CARDS]
const NO_PICK: CardPick = {}
const app = useApp.getState

/** What was changed for one card only. `shot`: the picture from the start, the middle or the end of the line */
export interface CardPick { dictionary?: string; picture?: AnkiPicture; shot?: number }
/** What a card gets when nothing else was chosen for it, and how the pictures are called. */
const MIDDLE = 1
const SHOTS = ['Start of the line', 'Middle', 'End of the line']
const shotsOf = ({ start, end }: { start: number; end: number }): number[] => { const edge = Math.min(0.1, (end - start) / 4); return [start + edge, (start + end) / 2, end - edge] }

/** Which definitions the fields take, in the words of `dictionary`; empty for the first one. */
export function fromFields(fields: Record<string, string>, dictionaries: Dictionary[]): string {
  const all = Object.values(fields).flatMap(markersIn).flatMap((n) => { const r = readMarker(n, dictionaries.filter((d) => d.enabled)); return r?.kind === 'definition' ? [r] : [] })
  if (!all.length || all.some((r) => r.which === 'main-definition' || r.which === 'glossary-first')) return ''
  return all.some((r) => r.which === 'glossary') ? 'all' : all.find((r) => r.which === 'one')?.id ?? ''
}
const meaningsIn = (all: AnkiMeaning[], choice: string): AnkiMeaning[] => (choice === 'all' ? all : [all.find((m) => m.id === choice) ?? all[0]].filter(Boolean))

interface LookProps {
  source: WordSource; word: NewWord; entry: WordEntry; example?: Example; /** only these sentences */ among?: Scanned[]
  choose: (e: Example) => void; pick: CardPick; change: (p: CardPick) => void
  /** plays the video from a line */
  watch?: (from: number) => void
}
/** What the card of a word will have: its sentence, its definition, and the sound and picture that go with it. */
function CardLook({ source, word, entry, example, among, choose, pick, change, watch }: LookProps) {
  const [list, setList] = useState<Example[] | null>(null)
  const [look, setLook] = useState<{ of: Example; audio?: string; picture?: string } | null>(null)
  const [about, setAbout] = useState<{ meanings: AnkiMeaning[]; picture?: string } | null>(null)
  const [stills, setStills] = useState<{ of: Example; list: (string | undefined)[] } | null>(null)
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const sound = useRef<HTMLAudioElement>(null)
  const voice = useApp((s) => s.voice?.installed)
  const s = useApp((x) => x.settings)
  const dictionaries = useApp((x) => x.dictionaries)
  const now = list?.find((e) => e.text === example?.text) ?? list?.[0]
  const latest = useRef(now)
  latest.current = now
  useEffect(() => {
    let live = true
    source.examples(word, SENTENCES, among).then((l) => { if (live) setList(l) }, (e: unknown) => { if (live) setList([]); app().fail(e) })
    return () => { live = false }
  }, [source, word, among])
  useEffect(() => {
    let live = true
    window.yokuyo.anki.about(ankiWordOf(entry.word)).then((a) => { if (live) setAbout(a) }, (e: unknown) => { if (live) setAbout({ meanings: [] }); app().fail(e) })
    return () => { live = false }
  }, [entry, dictionaries])
  const preview = async (e: Example) => {
    const made = await window.yokuyo.anki.preview(await e.request(ankiWordOf(entry.word, e.at)))
    if (latest.current === e) setLook({ of: e, ...made })
    return made
  }
  const video = source.kind === 'video'
  // The voice takes a moment for each sentence, so it only speaks when asked.
  useEffect(() => { if (video && now) preview(now).catch((e: unknown) => { if (latest.current === now) setLook({ of: now }); app().fail(e) }) }, [video, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = changing || pick.shot !== undefined
  useEffect(() => {
    if (!wanted || !now?.time || stills?.of === now) return
    let live = true
    const { time } = now
    now.request(ankiWordOf(entry.word)).then((r) => (r.book ? [] : window.yokuyo.anki.stills(r.mediaId, shotsOf(time)))).then((l) => { if (live) setStills({ of: now, list: l }) }, (e: unknown) => { if (live) setStills({ of: now, list: [] }); app().fail(e) })
    return () => { live = false }
  }, [wanted, now]) // eslint-disable-line react-hooks/exhaustive-deps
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
  const drawn = about?.picture
  const picture = pick.picture ?? s.cardPicture
  const shots = stills?.of === now ? stills.list : null
  const still = pick.shot !== undefined ? shots?.[pick.shot] : made?.picture
  const shown = picture === 'none' ? undefined : picture === 'word' ? drawn ?? still : still ?? (picture === 'both' ? drawn : undefined)
  const settled = made && about && (pick.shot === undefined || shots)
  const fromVideo = video && (picture === 'video' || picture === 'both' || (picture === 'word' && !drawn))
  const ofWord = !!drawn && (picture === 'word' || picture === 'both')
  const meanings = meaningsIn(about?.meanings ?? [], pick.dictionary ?? (dictionaryIn(dictionaries, s.cardDictionary) || fromFields(s.anki.fields, dictionaries)))
  const said = <span className="learn-said" lang="ja">{now.text.slice(0, from)}<b>{now.text.slice(from, to)}</b>{now.text.slice(to)}</span>
  const has = (video && picture !== 'none') || !!shown
  return (
    <div className={`learn-more ${has ? 'has-picture' : ''}`}>
      {has && (shown ? <img src={shown} alt="Picture for the card" /> : <div className="card-blank">{settled ? 'No picture' : 'Loading'}</div>)}
      <div>
        {now.time && watch ? <button type="button" className="learn-watch" data-tip="Watch from here" onClick={() => watch(now.time!.start)}>{said}<span className="learn-time"><Play size={14} fill="currentColor" strokeWidth={0} aria-hidden />{clock(now.time.start)}</span></button> : <p>{said}</p>}
        {now.translation && <p className="quiet">{now.translation}</p>}
        {meanings.length > 0 && <div className="learn-def">{meanings.map((m) => <div key={m.id}><small>{m.title}</small>{m.text}</div>)}</div>}
        <div className="row">
          {(video || voice) && <Button disabled={busy || (video && !made?.audio)} onClick={() => void hear()}>{playing ? <Pause size={17} aria-hidden /> : <Volume2 size={17} aria-hidden />}{playing ? 'Stop' : 'Hear it'}</Button>}
          {list.length > 1 && <Button variant="plain" onClick={() => { sound.current?.pause(); choose(list[(list.indexOf(now) + 1) % list.length]) }}><RefreshCw size={16} aria-hidden />Another sentence</Button>}
          {list.length > 1 && <span className="quiet">{list.indexOf(now) + 1} of {list.length}</span>}
          {(video || !!drawn || (about?.meanings.length ?? 0) > 1) && <Button variant="plain" aria-expanded={changing} onClick={() => setChanging(!changing)}><Images size={16} aria-hidden />Change card</Button>}
        </div>
        <audio ref={sound} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      </div>
      {changing && (
        <div className="learn-change">
          {(about?.meanings.length ?? 0) > 1 && (
            <div className="learn-from"><span>Definition from</span>
              <Select hideLabel label="Definition from" value={pick.dictionary ?? ''} onChange={(v) => change({ ...pick, dictionary: v || undefined })}
                options={[{ value: '', label: 'The same as all cards' }, { value: 'all', label: 'All dictionaries' }, ...about!.meanings.map((m) => ({ value: m.id, label: m.title }))]} />
            </div>
          )}
          {(video || !!drawn) && (
            <div className="learn-shots" role="group" aria-label="Picture">
              {video && (shots ?? SHOTS).map((src, i) => (!shots || src ? <button key={i} type="button" aria-pressed={fromVideo && (pick.shot ?? MIDDLE) === (shots?.length === 1 ? MIDDLE : i)} disabled={!shots} onClick={() => change({ ...pick, picture: 'video', shot: shots?.length === 1 ? undefined : i })}>{shots ? <img src={src} alt="" /> : <span className="card-blank" />}{shots?.length === 1 ? 'From the video' : SHOTS[i]}</button> : null))}
              {drawn && <button type="button" aria-pressed={ofWord} onClick={() => change({ ...pick, picture: 'word', shot: undefined })}><img src={drawn} alt="" />Of the word</button>}
              <button type="button" aria-pressed={picture === 'none' || (!video && !ofWord)} onClick={() => change({ ...pick, picture: 'none', shot: undefined })}><span className="card-blank"><ImageOff size={18} aria-hidden /></span>No picture</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Every word to learn of a video or a book, the most common first, to make cards of in one go. `read`: what was read of a book so far.
 *  `watch`: plays the video from a line, while the window steps `aside` and keeps all that was chosen. */
export function MakeCards({ sources, onClose, aside = false, watch }: { sources: { all: WordSource; read?: WordSource }; onClose: () => void; aside?: boolean; watch?: (from: number, cards: number) => void }) {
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
  const [picks, setPicks] = useState<ReadonlyMap<string, CardPick>>(new Map())
  const [scanned, setScanned] = useState<Scanned[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [rows, setRows] = useState(ROWS)
  const [at, setAt] = useState<{ card: number; of: number } | null>(null)
  const names = useApp((s) => s.settings.knownNames)
  const cardLevels = useApp((s) => s.settings.cardLevels)
  const alone = useApp((s) => s.settings.cardAlone)
  const levels = useMemo(() => ticks(cardLevels), [cardLevels])
  const here = useRef(true)
  const end = useRef<HTMLLIElement>(null)
  const box = useRef<HTMLUListElement>(null)
  const scrolled = useRef(0)
  useAwake()
  useEffect(() => { here.current = true; if (!app().voice) void app().refreshVoice(); return () => void (here.current = false) }, [])

  useEffect(() => {
    let live = true
    setWords(null); setError(null); setCounted(0); setByHand(new Map()); setChosen(new Map()); setPicks(new Map()); setScanned(null); setOpen(null); setRows(ROWS)
    source.words((done) => { if (live) setCounted(done); return live }).then((w) => w && toLearn(w, true, LISTED)).then((l) => { if (live) setWords(l || []) }, (e: unknown) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [source])

  // Every sentence is taken apart once; the ticks only choose among them.
  const searching = alone && !!words && !scanned
  useEffect(() => {
    if (!searching) return
    let live = true
    setCounted(0)
    source.scan(LISTED, (done) => { if (live) setCounted(done); return live }).then((l) => { if (live) setScanned(l ?? []) }, (e: unknown) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [source, searching])
  const among = useMemo(() => {
    const out = new Map<string, Scanned[]>()
    if (!alone || !scanned) return out
    const of = aloneIn(scanned, levels, gone)
    for (const w of words ?? []) if (levels.includes(w.level) && !gone.has(w.form)) { const l = of(w); if (l.length) out.set(w.form, l) }
    return out
  }, [alone, scanned, levels, gone, words])
  // A sentence that was picked may not fit the new choice.
  useEffect(() => setChosen(new Map()), [levels, alone])
  const counts = useMemo(() => { const n = new Map<KnownLevel, number>(); for (const w of words ?? []) if (!gone.has(w.form)) n.set(w.level, (n.get(w.level) ?? 0) + 1); return n }, [words, gone])
  const list = useMemo(() => (searching ? [] : words ?? []).filter((w) => !gone.has(w.form) && levels.includes(w.level) && (!alone || among.has(w.form))), [words, gone, levels, alone, among, searching])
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
  }, [more, rows, aside])
  // Back from the video, the list stands where it was.
  useEffect(() => { if (!aside && box.current) box.current.scrollTop = scrolled.current }, [aside])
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
    const s = app().settings
    const dictionary = dictionaryIn(app().dictionaries, s.cardDictionary)
    const then = s.cardStatus as KnownLevel
    await mineAll(todo.length, async (i) => {
      const word = todo[i]
      const entry = entries.get(word.form) ?? (await entryOf(word.form))
      const example = entry && (chosen.get(word.form) ?? (await source.examples(word, 1, among.get(word.form)))[0])
      if (!example) return null
      const pick = picks.get(word.form) ?? {}
      const from = pick.dictionary ?? dictionary
      return {
        ...(await example.request(ankiWordOf(entry.word, example.at))), picture: pick.picture ?? s.cardPicture,
        ...(from ? { dictionary: from } : {}), ...(pick.shot !== undefined && example.time ? { shotAt: shotsOf(example.time)[pick.shot] } : {}),
        ...(then ? { then: { level: then, words: [...new Set([word.form, ...(entry.guess ? [] : [entry.word.word])])], ...(s.cardRise && then < 5 ? { rise: entry.word.word } : {}) } } : {}),
      } as AnkiRequest
    }, (i) => { if (here.current) setAt({ card: i + 1, of: todo.length }); return here.current }, then ? knownName(s.knownNames, then) : undefined)
    if (here.current) onClose()
  }

  const busy = !!at
  const reading = !words || searching
  if (aside) return null
  return (
    <Dialog title="Make Anki cards" className="learn" onClose={onClose} footer={busy ? <Button data-stop onClick={onClose}>Stop</Button> : (
      <>
        <div className="learn-choices"><LookMenu video={source.kind === 'video'} /><ThenMenu /></div>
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
                  <span>of {plural(list.length, 'word')}, most common first</span>
                </>
              ) : <span>{plural(list.length, 'word')}, most common first</span>}
              <Button variant="plain" disabled={!picked.length && sizes.length > 0} onClick={() => { setByHand(new Map()); setNone(picked.length > 0) }}>{picked.length || sizes.length ? 'Choose none' : 'Choose all'}</Button>
            </div>
          )}
          {words && <div className="learn-which"><span>Words with status <StatusMenu counts={counts} /></span><span>Unknown words in the sentence <AloneMenu /></span></div>}
        </>
      )}
      {error ? <p role="alert" className="is-error">{error}</p> : reading ? <div className="learn-busy" role="status"><span className="quiet">{words ? 'Looking through the sentences' : 'Counting the words'}</span><Progress value={counted || undefined} label={words ? 'Looking through the sentences' : 'Counting the words'} /></div>
        : !list.length ? <p>{alone && levels.some((l) => counts.get(l)) ? 'No sentence here has exactly one word with a ticked status. Choose “Any number” to see the words.' : 'No word with a ticked status is left here that has no card yet.'}</p> : (
          <ul className="learn-list" ref={box} inert={busy} tabIndex={-1}>
            {shown.map((w, i) => {
              const entry = entries.get(w.form)
              const wide = open === w.form
              return (
                <li key={w.form} className={ticked(w, i) ? '' : 'is-off'}>
                  <div className="learn-row">
                    <label>
                      <input type="checkbox" checked={ticked(w, i)} onChange={(e) => setByHand(new Map([...byHand, [w.form, e.target.checked]]))} />
                      <b lang="ja"><span data-known={markOf(w.level, true)}>{w.form}</span></b>
                      <span className="quiet" lang="ja">{entry && entry.word.kana !== w.form && entry.word.kana}</span>
                      <span className="learn-mean">{entry && gloss(entry.word)}</span>
                      <span className="quiet learn-times">{plural(w.count, 'time')}</span>
                    </label>
                    <Button variant="plain" aria-label={`Mark ${w.form} as “${knownName(names, 5)}”`} onClick={() => void markKnown(w.form)}>Mark as “{knownName(names, 5)}”</Button>
                    <IconButton label={wide ? 'Hide the card' : 'Show the card'} aria-expanded={wide} disabled={!entry} onClick={() => setOpen(wide ? null : w.form)}><ChevronDown size={18} /></IconButton>
                  </div>
                  {wide && entry && <CardLook source={source} word={w} entry={entry} example={chosen.get(w.form)} among={among.get(w.form)} choose={(e) => { setChosen(new Map([...chosen, [w.form, e]])); setPicks((had) => new Map([...had, [w.form, { ...had.get(w.form), shot: undefined }]])) }}
                    pick={picks.get(w.form) ?? NO_PICK} change={(p) => setPicks(new Map([...picks, [w.form, p]]))} watch={watch && ((from) => { scrolled.current = box.current?.scrollTop ?? 0; hush(); watch(from, count) })} />}
                </li>
              )
            })}
            {more && <li ref={end} aria-hidden className="learn-end" />}
          </ul>
        )}
    </Dialog>
  )
}
