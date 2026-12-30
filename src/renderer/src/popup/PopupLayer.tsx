import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { ImagePlus, BookmarkCheck, BookmarkPlus, BookOpen, Mic, PenLine, Square, SquareStack, Volume2 } from 'lucide-react'
import type { AnkiWord, Cue, DictWord, KnownLevel, OwnFound, WordEntry, WordRange } from '@shared/types'
import { useSpeaking } from '@/books/speak'
import { Button, Dialog, IconButton, useTopDialog } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { DefineDialog } from '@/dictionary/Define'
import { Definitions, ENGLISH } from '@/dictionary/Definitions'
import { KanaMarks } from '@/dictionary/KanaMarks'
import { englishPlace, hasAccent, openOwn, useGlosses, useOwn, writtenOf } from '@/dictionary/own'
import { WordCard } from '@/dictionary/WordCard'
import { findExactly } from '@/dictionary/WordDialog'
import { hearSynthetic, recordingOf, wordKey, wordPattern } from '@/dictionary/words'
import { play } from '@/lessons/sound'
import { engine, useAwake } from '@/lib/engine'
import { isTyping } from '@/lib/hooks'
import { lineReadings } from '@/lib/readings'
import { isShortcut, holds, modifierOf, useShortcutName } from '@/lib/shortcuts'
import { saveWord, unsaveWord, useSaved } from '@/review/due'
import { usePart } from '@/lib/parts'
import { useApp } from '@/store/app'
import { FuriganaPicker } from '@/known/FuriganaPicker'
import { furiganaOff, setFurigana } from '@/known/furigana'
import { canHaveFurigana, ruleOf } from '@/lib/furigana'
import { parentOf } from '@/lib/known'
import { KnownPicker } from '@/known/KnownPicker'
import { ParentRow } from '@/known/ParentRow'
import { setLevel, toggleKnown, useKnownWords } from '@/known/marks'
import { PicturePanel, type PictureStep } from '@/pictures/PicturePanel'
import { usePicture, useTakesPictures } from '@/pictures/store'
import { WebPicker } from '@/pictures/WebPicker'
import { WordImage, pictureUrl } from '@/pictures/WordImage'
import { placeAt, type Place } from './place'
import { usePopupLook } from './look'
import { isVertical, pointAt, rangesAt, reach, rowsOf } from './point'
import { pickedIn, usePicked, usePickedDone, watchPicked } from './picked'
import { pointer, underPointer } from './pointer'
import { getHost, lookUpAt, usePopup, type Aim, type Line, type Open } from './store'
import { ankiWordOf, reviewWord } from './word'

/** Time to get from the word into its explanation. */
const GRACE = 350
/** The pointer has to rest this long, so that passing over a line opens nothing. */
const REST = 70

/** Where the word that is open stands in the line it was found in, in characters. */
const placeIn = ({ found, pick, where }: Open, cue: Line): WordRange => {
  const { scan } = found[pick]
  const from = where.from - (cue.from ?? 0)
  return { from: from + scan.from, to: from + scan.to }
}
/** What a card about this word holds. */
function ankiWord(open: Open): AnkiWord {
  const { found, pick, cue } = open
  const { word } = found[pick].entry
  const picked = pickedIn(open)
  if (!cue) return ankiWordOf(word, undefined, picked)
  const { from, to } = placeIn(open, cue)
  // Line breaks are left out of the sentence on the card.
  const breaks = (n: number) => (cue.text.slice(0, n).match(/\n/g) ?? []).length
  return ankiWordOf(word, from < 0 || to > cue.text.length ? undefined : [from - breaks(from), to - breaks(to)], picked)
}
/** Makes a card for the word that is open; false when there is none. */
export function sendOpenWord(check?: boolean): boolean {
  const { stack } = usePopup.getState()
  const top = stack.at(-1)
  // A word met inside a definition still belongs to the line that led there.
  const cue = stack.find((o) => o.cue)?.cue
  const card = getHost()?.card
  if (!top || !cue || !card) return false
  void card({ word: ankiWord(top), cue, check })
  return true
}

/** The word as its entry has it, and as it stands in the text. */
const knownForms = ({ found, pick }: Pick<Open, 'found' | 'pick'>): string[] => { const { scan, entry: { word } } = found[pick]; return [...new Set([word.word, scan.word, ...(word.also ?? [])])] }
/** The word just as the text has it, 食べた, when that is another form of it. Short kana could be anything, so they get no status alone. */
const exactForm = ({ found, pick, where }: Pick<Open, 'found' | 'pick' | 'where'>): string | undefined => {
  const { scan, led } = found[pick]
  if (led) return undefined
  const text = where.text.slice(scan.from, scan.to).replace(/\s/g, '').normalize('NFKC')
  return text !== scan.word && !knownForms({ found, pick }).includes(text) && (text.length > 3 || /[\p{Script=Han}々]/u.test(text)) ? text : undefined
}
/** What a status is given to: the word with all its forms, or only the form in the text once that has one of its own. */
const levelForms = (o: Pick<Open, 'found' | 'pick' | 'where'>): string[] => {
  const exact = exactForm(o)
  return exact && Object.hasOwn(useKnownWords.getState().words?.own ?? {}, exact) ? [exact] : knownForms(o)
}
/** Only the spelling in the text and the usual one: the list in Settings shows each of them. */
const furiganaForms = ({ found, pick }: Pick<Open, 'found' | 'pick'>): string[] => { const { scan, entry: { word } } = found[pick]; return [...new Set([word.word, scan.word])] }
const hasRuby = (ranges: Range[]): boolean => ranges.some((r) => {
  const at = r.startContainer.parentElement
  return !!at?.closest('.rd-point') || !!at?.closest('ruby')?.querySelector('rt')?.textContent?.trim()
})
/** Does something with the word under the pointer, else with the one that is open; false when there is neither. A word needn't be open:
 *  whoever goes from word to word is faster than the pop-up, which may still show the one before. `open`: its pop-up is there and shows what was done */
function withWord(act: (name: string, forms: string[], open: boolean, word: Pick<Open, 'found' | 'pick'>, /** it has furigana now */ ruby: () => boolean) => void): boolean {
  const { stack, aim } = usePopup.getState()
  const top = stack.at(-1)
  const run = (o: Omit<Open, 'id'>, open = true) => { const { scan, entry } = o.found[o.pick]; act(entry.word.word, levelForms(o), open, o, () => hasRuby(rangesAt(o.where, scan.from, scan.to))) }
  const runAim = ({ word }: Aim) => { word.then((o) => { if (o) run(o, usePopup.getState().stack.length > 0) }, useApp.getState().fail) }
  if (aim && stack.length < 2 && aim.x === pointer.x && aim.y === pointer.y) { runAim(aim); return true }
  const target = underPointer()
  const where = pointAt(pointer.x, pointer.y, target)
  if (!where) { if (top) run(top); else if (aim) runAim(aim); return !!(top ?? aim) }
  if (top?.where.root === where.root) {
    const { scan } = top.found[top.pick]
    const at = where.from + where.at - top.where.from
    if (at >= scan.from && at < scan.to) { run(top); return true }
  }
  // Text inside a pop-up is only read, unless a word in it was opened.
  if (top && target?.closest('.word-pop')) { run(top); return true }
  lookUpAt(where).then((found) => {
    const [first] = found
    if (first) act(first.entry.word.word, levelForms({ found, pick: 0, where }), false, { found, pick: 0 }, () => hasRuby(rangesAt(where, first.scan.from, first.scan.to)))
    else useApp.getState().toast('There is no word here that could be marked.')
  }, useApp.getState().fail)
  return true
}
/** The word under the pointer, or the one that is open, counts as known, or not any more; false when there is none. */
export const markOpenWord = (): boolean => withWord((name, forms) => void toggleKnown(name, forms))
/** Gives the word under the pointer, or the one that is open, this level; false when there is none. For the shortcuts level0..level5 and levelIgnored, on every screen that has them. */
export const markOpenWordAs = (level: KnownLevel): boolean => withWord((name, forms, open) => void setLevel(forms, level, open ? undefined : name))

/** Hides the furigana of this word everywhere, or shows it when it has none; once more leaves it to the settings again. */
export const switchFurigana = (): boolean => withWord((name, _, open, word, ruby) => {
  const forms = furiganaForms(word)
  const { toast, settings } = useApp.getState()
  if (furiganaOff()) return toast('Furigana is off here. Switch it on first to choose it for single words.')
  if (!forms.some(canHaveFurigana)) return toast(`${name} is written in kana, so it has no furigana.`)
  const rule = ruleOf(settings.furiganaWords, forms) ? undefined : ruby() ? 'never' : 'always'
  void setFurigana(forms, rule)
  if (!open) toast(rule ? `${name} now ${rule} has furigana` : `${name} has furigana as set in Settings`)
})

/** For every screen where a word with a level can be open. */
export const levelKeys = {
  level0: () => void markOpenWordAs(0), level1: () => void markOpenWordAs(1), level2: () => void markOpenWordAs(2), level3: () => void markOpenWordAs(3),
  level4: () => void markOpenWordAs(4), level5: () => void markOpenWordAs(5), levelIgnored: () => void markOpenWordAs(-1),
}

/** The word as the daily review keeps it: where it was found, with its endings. The line for that has a space for each line break, just as long. */
const reviewCard = async (open: Open, cue: Line) => reviewWord(await engine.analyzeText(cue.text.replace(/\s*\n\s*/g, ' '), false, lineReadings(cue)), placeIn(open, cue))

/** Opens the box to write a definition in. The pop-up closes, and the video goes on waiting. */
function write(open: Open, own: OwnFound[] | undefined): void {
  const { word } = open.found[open.pick].entry
  usePopup.setState({ writing: { word: word.word, kana: word.kana, had: writtenOf(own, word.word) } })
  usePopup.getState().close()
}

function Actions({ open, own, adding, onAdd }: { open: Open; own: OwnFound[] | undefined; adding: boolean; onAdd: () => void }) {
  const { fail, toast, settings, voice, refreshVoice } = useApp()
  const { entry: { word }, missing } = open.found[open.pick]
  const host = getHost()
  const route = useApp((s) => s.route.name)
  const lined = usePopup((s) => s.stack.some((o) => o.cue))
  const [card, setCard] = useState<Awaited<ReturnType<typeof reviewCard>>>(null)
  const saved = useSaved(card?.card ?? null)
  const review = usePart('review')
  const had = usePicture(word)
  const bold = !!usePicked(open) && settings.anki.boldPicked
  useEffect(() => { if (!voice) void refreshVoice() }, [voice, refreshVoice])
  useEffect(() => {
    let live = true
    setCard(null)
    if (open.cue) reviewCard(open, open.cue).then((c) => { if (live) setCard(c) }, () => {})
    return () => { live = false }
  }, [open])
  const hear = async () => {
    try {
      const real = await recordingOf(word)
      if (real) await play(real)
      else if (voice?.installed) await hearSynthetic(word)
      else toast('To hear any word, set up the synthetic voice once.', 'info', { label: 'Set it up', run: () => useApp.getState().go({ name: 'settings', section: 'voice' }) })
    } catch (e) { fail(e) }
  }
  const keep = async () => {
    if (!card || !open.cue || !host) return
    try {
      if (saved) { await unsaveWord(card.card); return toast('Taken out of your review') }
      if (!host.mediaId) {
        if (await host.save?.({ card: card.card, cue: open.cue, at: placeIn(open, open.cue) })) toast(`${word.word} is in your daily review`, 'good')
        return
      }
      const cue = open.cue as Cue // a recording has no other lines
      await saveWord(card.card, { mediaId: host.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, range: card.range })
      const far = useApp.getState().items.find((i) => i.id === host.mediaId)?.watchOnly
      if (far) await window.yokuyo.jellyfin.prepare(host.mediaId)
      toast(far ? `${word.word} will be in your review once its sound is here from Jellyfin` : `${word.word} is in your daily review`, 'good')
    } catch (e) { fail(e) }
  }
  return (
    <div className="word-pop-actions" data-no-scan>
      {hasAccent(word) && <IconButton label="Hear it" onClick={hear}><Volume2 size={18} /></IconButton>}
      {card && review && (host?.mediaId || host?.save) && <IconButton label={saved ? 'Take it out of your review' : 'Save to review'} pressed={saved} onClick={keep}>{saved ? <BookmarkCheck size={18} /> : <BookmarkPlus size={18} />}</IconButton>}
      {lined && host?.card && settings.anki.enabled && settings.anki.wordCards && <IconButton label={bold ? 'Make an Anki card, with what you highlighted in bold' : 'Make an Anki card'} pressed={bold} shortcut={route === 'studio' ? 'ankiLine' : 'ankiCard'} onClick={() => sendOpenWord()}><SquareStack size={18} /></IconButton>}
      {!missing && <IconButton label={writtenOf(own, word.word) ? 'Change your definition' : 'Write your own definition'} onClick={() => write(open, own)}><PenLine size={17} /></IconButton>}
      {settings.wordPictures && <IconButton label={had ? 'Change the picture' : 'Add a picture'} pressed={adding} onClick={onAdd}><ImagePlus size={18} /></IconButton>}
      {!missing && <IconButton label="Whole entry" onClick={() => { usePopup.setState({ entry: open.found[open.pick].entry }); usePopup.getState().close() }}><BookOpen size={18} /></IconButton>}
    </div>
  )
}

/** In place of an entry, for a word that no dictionary has. */
function Missing({ open, depth, look }: { open: Open; depth: number; look: (word: string) => void }) {
  // 書ける is explained by 書く
  const above = useKnownWords((s) => (s.words && parentOf(s.words, knownForms(open))?.word) ?? '')
  const [parent, setParent] = useState<DictWord | null>(null)
  useEffect(() => {
    let live = true
    setParent(null)
    if (above) findExactly(above).then((e) => { if (live) setParent(e?.word ?? null) }, () => {})
    return () => { live = false }
  }, [above])
  const others = useMemo(() => [
    ...(parent ? [{ word: parent, go: () => look(above) }] : []),
    ...open.found.flatMap((f, i) => (f.missing || f.entry.word.word === parent?.word ? [] : [{ word: f.entry.word, go: () => usePopup.getState().choose(depth, i) }])),
  ].slice(0, 4), [open, parent, above, depth, look])
  const gloss = useGlosses(useMemo(() => others.map((o) => o.word), [others]))
  return (
    <div className="word-pop-missing" data-no-scan>
      <p className="quiet">No dictionary has this word.</p>
      <Button onClick={() => write(open, undefined)}><PenLine size={16} aria-hidden />Write a definition</Button>
      {others.length > 0 && <ul aria-label="Other words here">{others.map(({ go, word }) => <li key={wordKey(word)}><button type="button" onClick={go}><strong lang="ja">{word.word}</strong><span lang="ja">{word.kana !== word.word && word.kana}</span><span className="quiet">{gloss(word)}</span></button></li>)}</ul>}
    </div>
  )
}

/** What a pop-up shows about a word. */
export function Card({ open, own, depth, sample, children }: { open: Open; /** what the added dictionaries say */ own: OwnFound[] | undefined; depth: number; /** only to look at, with this picture */ sample?: string; /** stays in view at the bottom, above the statuses */ children?: ReactNode }) {
  const { entry, missing } = open.found[open.pick]
  const { word, sure } = entry
  const dictionaries = useApp((s) => s.dictionaries)
  const pictures = useApp((s) => s.settings.wordPictures)
  const had = usePicture(word)
  const src = !pictures ? undefined : sample ?? (had && pictureUrl(had))
  // Another word in the same pop-up starts without the panel.
  const at = `${open.id}/${wordKey(word)}`
  const [step, setStep] = useState<{ at: string; step: PictureStep } | null>(null)
  const adding = pictures && step?.at === at ? step.step : null
  const add = (s: PictureStep | null) => setStep(s && { at, step: s })
  useEffect(() => { if (adding) { usePopup.setState({ adding: true, pinned: true }); return () => usePopup.setState({ adding: false }) } }, [adding])
  useKnownWords((s) => s.words) // a form may get a status of its own
  const onTyping = useCallback((on: boolean) => usePopup.setState(on ? { adding: true, pinned: true } : { adding: false }), [])
  const box = useRef<HTMLElement>(null)
  useTakesPictures(pictures && !sample ? word : null, () => box.current?.closest('.word-pop') ?? null, () => add(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useCallback((name: string) => { findExactly(name).then((e) => { if (e) usePopup.getState().show(depth, { ...open, pick: 0, found: [{ scan: { ...open.found[open.pick].scan, word: name }, entry: e, led: true }] }, true); else useApp.getState().toast(`None of the dictionaries has “${name}”.`) }, useApp.getState().fail) }, [open, depth])
  return (
    <>
      <header ref={box}>
        <div className="word-pop-head">
          <strong lang="ja">{word.word}</strong>
          {word.kana && <span className="word-pop-kana">{hasAccent(word) ? word.accents.slice(0, 3).map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>) : word.kana !== word.word && <span lang="ja">{word.kana}</span>}</span>}
        </div>
        <Actions open={open} own={own} adding={!!adding} onAdd={() => add(adding ? null : 'menu')} />
      </header>
      {adding && <PicturePanel key={at} word={word} meaning={word.meaning} had={had} step={adding} onStep={add} onDone={() => add(null)}
        onWeb={(site, text) => { usePopup.setState({ picking: { word: { word: word.word, kana: word.kana }, site, text } }); usePopup.getState().close() }} />}
      {adding !== 'search' && <>
      {open.found.length > 1 && !missing && (
        <div className="word-pop-more" role="group" aria-label="Words here" data-no-scan>
          {open.found.map((f, i) => <button key={wordKey(f.entry.word) + i} type="button" lang="ja" aria-pressed={i === open.pick} onClick={() => usePopup.getState().choose(depth, i)}>{f.entry.word.word}</button>)}
        </div>
      )}
      {!sample && <ParentRow key={`parent ${at}`} name={word.word} forms={knownForms(open)} exact={exactForm(open)} look={look} onTyping={onTyping} />}
      <FuriganaPicker forms={furiganaForms(open)} />
      <div className="word-body">
        <div className="word-body-text">
      {missing && <Missing open={open} depth={depth} look={look} />}
      {!sure && <p className="quiet">Several words sound like this. This is the most common one.</p>}
      {word.meaning && englishPlace(dictionaries) === 'head' && <p data-def={ENGLISH}>{word.meaning}</p>}
      {!missing && <Definitions key={wordKey(word)} word={word} found={own} look={look} />}
        </div>
        {src && <WordImage key={src} word={word.word} src={src} from={had?.from} />}
      </div>
      </>}
      <div className="word-pop-foot">
        {children}
        {adding !== 'search' && <KnownPicker forms={levelForms(open)} keys missing={missing} cry={open.found[open.pick].scan.cry} />}
      </div>
    </>
  )
}

function Panel({ open: next, depth, dialog }: { open: Open; depth: number; dialog: HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null)
  const look = usePopupLook()
  const own = useOwn(next.found[next.pick].entry.word)
  // Only shown with everything in it: how high it is decides where it goes. Until then the word before stays.
  const [view, setView] = useState<{ open: Open; own: OwnFound[] } | null>(null)
  if (own && (view?.open !== next || view.own !== own)) setView({ open: next, own })
  const [pos, setPos] = useState<Place | null>(null)
  /** the part that stays in view at the bottom: how high it is, and whether only the statuses can stay */
  const [foot, setFoot] = useState({ high: 0, tight: false })
  const side = useRef<{ id: number; up?: boolean } | null>(null)
  useLayoutEffect(() => { if (!box.current?.matches(':popover-open')) box.current?.showPopover() }, [dialog])
  useLayoutEffect(() => {
    if (!view) return
    const el = box.current!
    const { id, where, found, pick } = view.open
    const { scan } = found[pick]
    const place = () => {
      const rows = rowsOf(rangesAt(where, scan.from, scan.to))
      // The line was drawn anew before this was ever shown. Unseen it would hold the video for nothing.
      if (!rows.length) return side.current ? undefined : usePopup.getState().close(depth)
      // Something that opens in it later doesn't make it jump to the other side of the word.
      const { up, ...at } = placeAt(rows, el.offsetWidth, el.scrollHeight + 2, { width: innerWidth, height: innerHeight }, isVertical(where.root), useApp.getState().settings.popupHeight, side.current?.id === id ? side.current.up : undefined)
      side.current = { id, up }
      setPos((p) => (p && p.left === at.left && p.top === at.top && p.maxHeight === at.maxHeight ? p : at))
      const high = (s: string) => el.querySelector(`.word-pop-foot ${s}`)?.getBoundingClientRect().height ?? 0
      const [say, status] = [high('> .word-pop-say'), high('> .known-picker')]
      const tight = say > 0 && say + status > at.maxHeight * 0.4
      const now = Math.round((tight ? 0 : say) + status)
      setFoot((f) => (f.high === now && f.tight === tight ? f : { high: now, tight }))
    }
    place()
    // At once, or the new content would be seen for a moment in the old place.
    const ro = new ResizeObserver(() => flushSync(place))
    ro.observe(el.firstElementChild!)
    return () => ro.disconnect()
  }, [view])
  return (
    <div ref={box} popover="manual" className="word-pop" {...look} role="dialog" aria-label={(view?.open ?? next).found[(view?.open ?? next).pick].entry.word.word} data-depth={depth} data-tight={foot.tight || undefined} style={{ ...look.style, ['--foot' as string]: `${foot.high}px`, ...(pos ?? { visibility: 'hidden' }) }}>
      <div className="word-pop-in">{view && <Card open={view.open} own={view.own} depth={depth}>{view.open.cue && <Sentence cue={view.open.cue} />}</Card>}</div>
      {view && <CardWithBold open={view.open} />}
    </div>
  )
}

/** Beside what was highlighted: the buttons at the top may be out of sight by then. It lies over the text, because nothing may move under the pointer. */
function CardWithBold({ open }: { open: Open }) {
  const { enabled, wordCards, boldPicked } = useApp((s) => s.settings.anki)
  const lined = usePopup((s) => s.stack.some((o) => o.cue))
  const done = usePickedDone(open)
  const key = useShortcutName(useApp((s) => s.route.name) === 'studio' ? 'ankiLine' : 'ankiCard')
  if (!done || !lined || !getHost()?.card || !enabled || !wordCards || !boldPicked) return null
  return <div className="word-pop-bold" data-no-scan><Button variant="solid" onClick={() => sendOpenWord()}><SquareStack size={16} aria-hidden />Card with this in bold{key && <kbd>{key}</kbd>}</Button></div>
}

/** What can be done with the sentence of a book. */
function Sentence({ cue }: { cue: Line }) {
  const host = getHost()
  const busy = useSpeaking((s) => (s.key ? s.state : null))
  const [hear, practice] = [useShortcutName('hearSentence'), useShortcutName('practiceSentence')]
  if (!host?.hear && !host?.practice) return null
  return (
    <div className="word-pop-say" data-no-scan>
      {host.hear && <Button disabled={busy === 'practice'} onClick={() => void host.hear?.(cue)}>{busy === 'say' ? <Square size={16} aria-hidden /> : <Volume2 size={17} aria-hidden />}{busy === 'say' ? 'Stop' : busy === 'wait' ? 'Getting ready' : 'Hear the sentence'}{hear && <kbd>{hear}</kbd>}</Button>}
      {host.practice && <Button variant="voice" disabled={busy === 'practice'} onClick={() => void host.practice?.(cue)}><Mic size={17} aria-hidden />{busy === 'practice' ? 'Getting ready' : 'Practice it'}{practice && <kbd>{practice}</kbd>}</Button>}
    </div>
  )
}

/** Marks the words that are open where they stand. */
function useMarks(stack: Open[]) {
  const words = useKnownWords((s) => s.words) // a mark draws the line anew
  const furigana = useApp((s) => s.settings.furiganaWords) // and so does this
  useEffect(() => {
    const ranges = stack.flatMap((o) => { const { scan } = o.found[o.pick]; return rangesAt(o.where, scan.from, scan.to) })
    if (ranges.length) CSS.highlights.set('looked-up', new Highlight(...ranges))
    return () => void CSS.highlights.delete('looked-up')
  }, [stack, words, furigana])
}

/** Listens for the pointer over Japanese text, and shows what the dictionaries say. Only there while the setting is on. */
export function PopupLayer() {
  const stack = usePopup((s) => s.stack)
  const entry = usePopup((s) => s.entry)
  const writing = usePopup((s) => s.writing)
  const picking = usePopup((s) => s.picking)
  const dialog = useTopDialog()
  const fail = useApp((s) => s.fail)
  useMarks(stack)
  useAwake(stack.length > 0 || !!entry || !!writing || !!picking)
  // Whatever is open belongs to what was on top before.
  useEffect(() => usePopup.getState().close(), [dialog])

  useEffect(() => {
    const picking = watchPicked()
    let rest = 0
    let leave = 0
    let left = 0
    let token = 0
    let x = -1
    let y = -1
    const state = usePopup.getState
    const trigger = () => useApp.getState().settings.popupTrigger
    const look = async (target: Element | null, how: 'point' | 'click') => {
      const where = pointAt(x, y, target)
      const inside = target?.closest<HTMLElement>('.word-pop')
      const depth = inside ? +inside.dataset.depth! + 1 : 0
      if (!where) return
      const now = state().stack[depth]
      if (now?.where.root === where.root && now.where.from === where.from && now.where.text === where.text) {
        const { scan } = now.found[now.pick]
        if (where.at >= scan.from && where.at < scan.to) { if (how === 'click') usePopup.setState({ pinned: true }); return }
      }
      const mine = ++token
      try {
        const found = await lookUpAt(where)
        // Something else was pointed at meanwhile, or the line is gone.
        if (mine !== token || !where.root.isConnected) return
        // The first look-up takes a moment. The pointer may have gone on since, and the line may have been drawn anew, with its furigana.
        const now = pointAt(x, y, document.elementFromPoint(x, y))
        if (now?.root === where.root) where.pieces = now.pieces
        if (how === 'point' && found.length) {
          const at = now && now.root === where.root ? now.from + now.at : -1
          if (!found.some(({ scan }) => at >= where.from + scan.from && at < where.from + scan.to)) return
        }
        if (!found.length) {
          if (how === 'click') useApp.getState().toast('The dictionaries don’t have this word. Names and new words are often missing.')
          return
        }
        const cueId = where.root.dataset.scanCue
        state().show(depth, { found, pick: 0, where, cue: cueId === undefined ? undefined : getHost()?.cue(cueId, where.from + where.at) }, how === 'click')
      } catch (e) { fail(e) }
    }
    /** How many of the open pop-ups the pointer is still at: in one of them, or on the word of one. */
    const staying = (target: Element | null): number => {
      const { stack: open } = state()
      const panel = target?.closest<HTMLElement>('.word-pop')
      const keep = panel ? +panel.dataset.depth! + 1 : 0
      const onWord = open.findIndex((o) => rowsOf(rangesAt(o.where, o.found[o.pick].scan.from, o.found[o.pick].scan.to)).some((r) => { const [dx, dy] = reach(o.where.root, 0, 10); return x >= r.left - dx && x <= r.right + dx && y >= r.top - dy && y <= r.bottom + dy }))
      return Math.max(keep, onWord + 1)
    }
    /** Closes what the pointer has left: everything deeper than the panel it is in. */
    const settle = (target: Element | null) => {
      if (picking.dragging()) return // whoever highlights a definition may well go past its edge
      const { popupAutoClose: auto, popupCloseSec } = useApp.getState().settings
      const goes = (stay: number) => !state().adding && stay < state().stack.length && (auto || !state().pinned || stay > 0)
      const stay = staying(target)
      // The time the user chose counts from leaving, and not from the last move after that.
      if (auto && leave && goes(stay) && stay === left) return
      clearTimeout(leave)
      leave = 0
      if (!goes(stay)) return
      left = stay
      leave = window.setTimeout(() => {
        leave = 0
        // Another word may have opened meanwhile, with the pointer resting on it.
        const now = staying(x < 0 ? null : document.elementFromPoint(x, y))
        if (goes(now)) state().close(now)
      }, auto ? popupCloseSec * 1000 : GRACE)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || (e.clientX === x && e.clientY === y)) return
      x = e.clientX
      y = e.clientY
      const target = e.target instanceof Element ? e.target : null
      settle(target)
      clearTimeout(rest)
      // Dragging picks text. The other buttons can be what looks words up.
      if (e.buttons & 3) return
      const area = target?.closest<HTMLElement>('[data-scan]')
      const held = holds('pointWord', e)
      // On the way to the button, a word in the same definitions would open on top of what is highlighted.
      if (!held && target?.closest('.word-pop') && usePicked.getState().now) return
      if (!area || !(held || (trigger() === 'hover' && area.dataset.scan === 'hover'))) return
      rest = window.setTimeout(() => void look(target, 'point'), held ? 15 : REST)
    }
    const key = (e: KeyboardEvent) => {
      if ((e.key === 'Escape' || (!isTyping(e.target) && isShortcut('stop', e))) && state().stack.length) {
        e.stopPropagation()
        e.preventDefault()
        token++
        return state().close(state().stack.length - 1)
      }
      const points = modifierOf(e) ? holds('pointWord', { shiftKey: e.key === 'Shift', ctrlKey: e.key === 'Control', altKey: e.key === 'Alt' }) : isShortcut('pointWord', e)
      if (points && !e.repeat && !isTyping(e.target)) void look(document.elementFromPoint(x, y), 'point')
    }
    const click = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (picking.justPicked()) return void usePopup.setState({ pinned: true }) // let go of outside the pop-up
      // A button may be gone by now, because of this very click.
      const within = (what: string) => e.composedPath().some((n) => n instanceof Element && n.matches(what))
      if (within('.word-pop') && !target?.closest('[data-scan]')) return void usePopup.setState({ pinned: true })
      const area = target?.closest<HTMLElement>('[data-scan]')
      const own = target?.closest('.word-pop [data-scan] button')
      if (area?.dataset.scan === 'hover' && !own && getSelection()?.isCollapsed !== false) {
        x = e.clientX
        y = e.clientY
        if (pointAt(x, y, target)) return void look(target, 'click')
      }
      if (!within('.word-pop, .toasts')) { token++; state().close() }
    }
    // A page that scrolls takes the word away from under its explanation.
    const scroll = (e: Event) => { const [first] = state().stack; if (first && e.target instanceof Node && e.target.contains(first.where.root)) state().close() }
    const out = () => { clearTimeout(rest); x = y = -1; settle(null) }
    addEventListener('pointermove', move, { passive: true })
    addEventListener('keydown', key, true)
    addEventListener('click', click)
    addEventListener('scroll', scroll, true)
    document.documentElement.addEventListener('pointerleave', out)
    return () => {
      clearTimeout(rest); clearTimeout(leave); token++; picking.stop()
      removeEventListener('pointermove', move); removeEventListener('keydown', key, true); removeEventListener('click', click); removeEventListener('scroll', scroll, true)
      document.documentElement.removeEventListener('pointerleave', out)
      state().close()
    }
  }, [fail])

  const panels = stack.map((o, i) => <Panel key={i} open={o} depth={i} dialog={dialog} />)
  return (
    <>
      {dialog ? createPortal(panels, dialog) : panels}
      {writing && <DefineDialog {...writing} onClose={() => { usePopup.setState({ writing: null }); getHost()?.release?.() }} />}
      {picking && <WebPicker {...picking} onClose={() => { usePopup.setState({ picking: null }); getHost()?.release?.() }} />}
      {entry && <EntryDialog entry={entry} onClose={() => { usePopup.setState({ entry: null }); getHost()?.release?.() }} />}
    </>
  )
}

/** The whole entry of a word. */
export function EntryDialog({ entry: first, onClose }: { entry: WordEntry; onClose: () => void }) {
  const fail = useApp((s) => s.fail)
  const toast = useApp((s) => s.toast)
  const [entry, setEntry] = useState(first)
  const open = (w: DictWord) => { engine.wordEntry({ surface: w.word, reading: w.kana }).then(async (e) => setEntry(e ?? { word: await openOwn(w), others: [], sure: true }), fail) }
  const look = (word: string) => { findExactly(word).then((e) => { if (e) setEntry(e); else toast(`None of the dictionaries has “${word}”.`) }, fail) }
  return <Dialog title="Dictionary" onClose={onClose} className="word-dialog"><WordCard word={entry.word} others={entry.others} sure={entry.sure} onOpen={open} onLook={look} /></Dialog>
}
