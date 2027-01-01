import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { AudioLines, BookmarkCheck, BookmarkPlus, BookOpen, Check, Ellipsis, ImagePlus, Mic, PenLine, Square, SquareStack, Volume2 } from 'lucide-react'
import type { AnkiWord, Cue, DictWord, KnownLevel, OwnFound, WordEntry, WordRange } from '@shared/types'
import { useMining } from '@/anki/mine'
import { useSpeaking } from '@/books/speak'
import { Button, Dialog, IconButton, useTopDialog } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { DefineDialog } from '@/dictionary/Define'
import { Definitions, DictBar, ENGLISH, sourcesOf } from '@/dictionary/Definitions'
import { KanaMarks } from '@/dictionary/KanaMarks'
import { englishPlace, hasAccent, openOwn, useGlosses, useOwn, writtenOf } from '@/dictionary/own'
import { WordCard } from '@/dictionary/WordCard'
import { findExactly } from '@/dictionary/WordDialog'
import { hearWord, wordKey, wordPattern } from '@/dictionary/words'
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
import { markOf, markedAs } from '@/lib/known'
import { hasDrawing } from '@shared/pictures'
import { KnownPicker } from '@/known/KnownPicker'
import { WordForm } from '@/dictionary/WordForm'
import { exactIn, sharedForms, type Opened } from '@/lib/opens'
import { setLevel, toggleKnown, useKnownWords, useLevel } from '@/known/marks'
import { PicturePanel, type PictureStep } from '@/pictures/PicturePanel'
import { useAutoPicture, usePicture, useTakesPictures } from '@/pictures/store'
import { WebPicker } from '@/pictures/WebPicker'
import { WordImage, pictureUrl } from '@/pictures/WordImage'
import { pictureRoom, placeAt, type Place } from './place'
import { usePopupLook } from './look'
import { isVertical, pointAt, rangesAt, reach, rowsOf } from './point'
import { pickedIn, usePicked, usePickedDone, watchPicked } from './picked'
import { pointer, underPointer } from './pointer'
import { steppedHere } from './step'
import { getHost, lookUpAt, usePopup, type Aim, type Found, type Line, type Open } from './store'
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

const knownForms = ({ found, pick }: Pick<Open, 'found' | 'pick'>): string[] => {
  const { scan, entry: { word, guess } } = found[pick]
  return sharedForms(scan, { word: word.word, also: word.also, guess }, useApp.getState().settings.knownParents)
}
/** The word just as the text has it, 食べた, when that is another form of it. */
const exactForm = ({ found, pick, where }: Pick<Open, 'found' | 'pick' | 'where'>): string | undefined => {
  const { scan, led } = found[pick]
  return led ? undefined : exactIn(where.text.slice(scan.from, scan.to), scan.word, knownForms({ found, pick }))
}
/** What a status is given to: the word with all its forms, or only the form in the text once that has one of its own. For 自分で that is 自分; `then` is what an expression follows. */
const levelForms = (o: Pick<Open, 'found' | 'pick' | 'where'>): { forms: string[]; then?: Opened } => {
  const { scan, then, led } = o.found[o.pick], { words } = useKnownWords.getState()
  const forms = knownForms(o)
  return words ? markedAs(words, { from: scan.from, to: scan.to, word: scan.word, phrase: !!scan.about, only: !led && scan.about?.only, forms, exact: exactForm(o), then }) : { forms }
}
/** 抱く だく beside 抱く いだく; just the word when no other here is written the same. */
const chipName = (all: Found[], { entry: { word } }: Found): string => (all.filter((f) => f.entry.word.word === word.word).length > 1 ? `${word.word} ${word.kana}` : word.word)
/** Only the spelling in the text and the usual one: the list in Settings shows each of them. */
const furiganaForms = ({ found, pick }: Pick<Open, 'found' | 'pick'>): string[] => { const { scan, entry: { word, guess } } = found[pick]; return [...new Set([...(guess ? [] : [word.word]), scan.word, ...(scan.of ? [scan.of] : [])])] }
const hasRuby = (ranges: Range[]): boolean => ranges.some((r) => {
  const at = r.startContainer.parentElement
  return !!at?.closest('.rd-point') || !!at?.closest('ruby')?.querySelector('rt')?.textContent?.trim()
})
/** Does something with the word under the pointer, else with the one that is open; false when there is neither. A word needn't be open:
 *  whoever goes from word to word is faster than the pop-up, which may still show the one before. `open`: its pop-up is there and shows what was done */
function withWord(act: (name: string, mark: { forms: string[]; then?: Opened }, open: boolean, word: Pick<Open, 'found' | 'pick'>, /** it has furigana now */ ruby: () => boolean) => void): boolean {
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
export const markOpenWord = (): boolean => withWord((name, { forms, then }) => void toggleKnown(name, forms, then))
/** Gives the word under the pointer, or the one that is open, this level; false when there is none. For the shortcuts level0..level5 and levelIgnored, on every screen that has them. */
export const markOpenWordAs = (level: KnownLevel): boolean => withWord((name, { forms }, open) => void setLevel(forms, level, open ? undefined : name))

/** Hides the furigana of this word everywhere, or shows it when it has none; once more leaves it to the settings again. */
export const switchFurigana = (): boolean => withWord((name, _, open, word, ruby) => {
  const forms = furiganaForms(word)
  const { toast, settings } = useApp.getState()
  if (furiganaOff()) return toast('Furigana is off here. Turn it on first to choose it for single words.')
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

function Actions({ open, own, adding, auto, onAdd, quiet, children }: { open: Open; own: OwnFound[] | undefined; adding: boolean; /** it shows a picture that was found by itself */ auto: boolean; onAdd: () => void; quiet?: boolean; /** what can be done with the sentence */ children?: ReactNode }) {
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
  const anki = useCard(open)
  useEffect(() => { if (!voice) void refreshVoice() }, [voice, refreshVoice])
  useEffect(() => {
    let live = true
    setCard(null)
    if (open.cue) reviewCard(open, open.cue).then((c) => { if (live) setCard(c) }, () => {})
    return () => { live = false }
  }, [open])
  const hear = async () => {
    try {
      if (await hearWord(word)) return
      if (!hasAccent(word)) toast('Nobody has recorded this word there.')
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
  const size = quiet ? 17 : 18
  const makes = lined && !!host?.card && settings.anki.enabled && settings.anki.wordCards
  const names = {
    write: writtenOf(own, word.word) ? 'Change your definition' : 'Write your own definition',
    picture: had || auto ? 'Change the picture' : 'Add a picture',
    card: bold ? 'Make an Anki card, with what you highlighted in bold' : 'Make an Anki card',
  }
  const wholeEntry = () => { usePopup.setState({ entry: open.found[open.pick].entry }); usePopup.getState().close() }
  const cardKey = route === 'studio' ? 'ankiLine' : 'ankiCard'
  const hearButton = (hasAccent(word) || (settings.wordRecordings && !!word.kana)) && <IconButton label="Hear it" onClick={hear}><Volume2 size={size} /></IconButton>
  const reviewButton = card && review && (host?.mediaId || host?.save) && <IconButton label={saved ? 'Take it out of your review' : 'Save to review'} pressed={saved} onClick={keep}>{saved ? <BookmarkCheck size={size} /> : <BookmarkPlus size={size} />}</IconButton>
  const inAnki = anki.id !== null && <IconButton className="anki-has" label="In Anki. Open the card" onClick={() => void anki.show()}><SquareStack size={size} aria-hidden /><Check size={10} strokeWidth={4} className="anki-tick" aria-hidden /></IconButton>
  if (quiet) {
    const hidden = settings.popupHide.includes('buttons')
    return (
      <div className="quiet-actions" data-no-scan>
        {!hidden && hearButton}
        {children}
        {!hidden && <>
          {inAnki || (makes && <IconButton label={names.card} pressed={bold} shortcut={cardKey} onClick={() => sendOpenWord()}><SquareStack size={size} /></IconButton>)}
          {reviewButton}
          <More>
            {inAnki && makes && <button type="button" onClick={() => sendOpenWord()}><SquareStack size={16} aria-hidden />{bold ? 'Another card, with this in bold' : 'Make another card'}</button>}
            {settings.wordPictures && <button type="button" onClick={onAdd}><ImagePlus size={16} aria-hidden />{names.picture}</button>}
            {!missing && <button type="button" onClick={() => write(open, own)}><PenLine size={16} aria-hidden />{names.write}</button>}
            {!missing && <button type="button" onClick={wholeEntry}><BookOpen size={16} aria-hidden />Whole entry</button>}
            <FuriganaPicker forms={furiganaForms(open)} />
          </More>
        </>}
      </div>
    )
  }
  return (
    <div className="word-pop-actions" data-no-scan>
      {hearButton}
      {reviewButton}
      {makes && <IconButton label={names.card} pressed={bold} shortcut={cardKey} onClick={() => sendOpenWord()}><SquareStack size={18} /></IconButton>}
      {inAnki}
      {!missing && <IconButton label={names.write} onClick={() => write(open, own)}><PenLine size={17} /></IconButton>}
      {settings.wordPictures && <IconButton label={names.picture} pressed={adding} onClick={onAdd}><ImagePlus size={18} /></IconButton>}
      {!missing && <IconButton label="Whole entry" onClick={wholeEntry}><BookOpen size={18} /></IconButton>}
    </div>
  )
}

/** What is wanted less often, behind three dots. It lies on top of everything, however low the pop-up is. */
function More({ children }: { children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  return (
    <>
      <button type="button" className="icon-btn quiet-dots" aria-label="More" data-tip={open ? undefined : 'More'} popoverTarget={id} aria-expanded={open}><Ellipsis size={18} aria-hidden /></button>
      <div ref={menu} id={id} popover="auto" className="quiet-menu" onToggle={(e) => setOpen(e.newState === 'open')} onClick={(e) => { if (!(e.target as Element).closest('.furigana-picker')) menu.current?.hidePopover() }}>{children}</div>
    </>
  )
}
const openMenu = (): HTMLElement | null => document.querySelector<HTMLElement>('.quiet-menu:popover-open')

/** The card that Anki has of the open word. Asked for each time one is opened, and when the window comes to the front again: a card may be gone by then. */
function useCard(open: Open): { id: number | null; show: () => Promise<void> } {
  const on = useApp((s) => s.settings.anki.enabled && s.settings.anki.showCards)
  const changes = useMining((s) => s.changes)
  const [found, setFound] = useState<{ open: Open; id: number | null } | null>(null)
  const mine = useRef(0)
  const look = useCallback(async () => {
    const turn = ++mine.current
    const id = on && open.id ? await window.yokuyo.anki.find(furiganaForms(open)).catch(() => null) : null
    if (turn === mine.current) setFound({ open, id })
    return id
  }, [open, on])
  useEffect(() => {
    void look()
    const again = () => void look()
    addEventListener('focus', again)
    return () => { mine.current++; removeEventListener('focus', again) }
  }, [look, changes])
  const show = async () => {
    try {
      const id = await look()
      if (id === null) useApp.getState().toast('This card is no longer in Anki, or Anki was closed.')
      else await window.yokuyo.anki.show(id)
    } catch (e) { useApp.getState().fail(e) }
  }
  return { id: found?.open === open ? found.id : null, show }
}

/** In place of an entry, for a word that no dictionary has. */
function Missing({ open, depth }: { open: Open; depth: number }) {
  const others = useMemo(() => open.found.flatMap((f, i) => (f.missing ? [] : [{ word: f.entry.word, go: () => usePopup.getState().choose(depth, i) }])).slice(0, 4), [open, depth])
  const gloss = useGlosses(useMemo(() => others.map((o) => o.word), [others]))
  return (
    <div className="word-pop-missing" data-no-scan>
      <p className="quiet">No dictionary has this word.</p>
      <Button onClick={() => write(open, undefined)}><PenLine size={16} aria-hidden />Write a definition</Button>
      {others.length > 0 && <ul aria-label="Other words here">{others.map(({ go, word }) => <li key={wordKey(word)}><button type="button" onClick={go}><strong lang="ja">{word.word}</strong><span lang="ja">{word.kana !== word.word && word.kana}</span><span className="quiet">{gloss(word)}</span></button></li>)}</ul>}
    </div>
  )
}

/** How the word is said, each way in a row. */
function Readings({ word }: { word: DictWord }) {
  if (!word.kana) return null
  return <span className="word-pop-kana">{hasAccent(word) ? word.accents.slice(0, 3).map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>) : word.kana !== word.word && <span lang="ja">{word.kana}</span>}</span>
}
/** The word with its reading above it, in the color of its status. */
function HeadAbove({ word, forms, then }: { word: DictWord; forms: string[]; then?: Opened }) {
  const hide = useApp((s) => s.settings.popupHide)
  const colored = useApp((s) => s.settings.knownWords)
  const level = useLevel(forms, then)?.level ?? 0
  const pitch = hasAccent(word) && !hide.includes('pitch')
  // A word in kana is its own reading, so the line for the pitch goes over the word itself.
  const kana = word.kana === word.word && !hide.includes('word')
  const [first, ...more] = word.accents.slice(0, 3)
  return (
    <>
      <span className="above-word" data-known={colored ? markOf(level, true) : undefined}>
        {!kana && word.kana && !hide.includes('pitch') && <span className="above-read">{pitch ? <KanaMarks word={word} /> : <span lang="ja">{word.kana}</span>}</span>}
        {!hide.includes('word') && <strong lang="ja">{kana && pitch ? <KanaMarks word={word} /> : word.word}</strong>}
      </span>
      {pitch && <span className="above-names"><PatternName id={wordPattern(word, first)} />{more.map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>)}</span>}
    </>
  )
}

/** What a pop-up shows about a word. */
export function Card({ open, own, depth, sample, children }: { open: Open; /** what the added dictionaries say */ own: OwnFound[] | undefined; depth: number; /** only to look at, with this picture */ sample?: string; /** stays in view at the bottom, above the statuses */ children?: ReactNode }) {
  const { entry, missing, scan } = open.found[open.pick]
  const { word, sure } = entry
  const dictionaries = useApp((s) => s.dictionaries)
  const pictures = useApp((s) => s.settings.wordPictures)
  const layout = useApp((s) => s.settings.popupLayout)
  const oneDict = useApp((s) => s.settings.popupOneDict)
  const hide = useApp((s) => s.settings.popupHide)
  const quiet = layout !== 'full'
  const had = usePicture(word)
  const auto = useAutoPicture(word, !sample && !missing && !had && !!own && !hasDrawing(own))
  const src = !pictures ? undefined : sample ?? (had ? pictureUrl(had) : auto ? pictureUrl(auto) : undefined)
  const soon = (pictures && auto === undefined) || undefined
  // Another word in the same pop-up starts without the panel.
  const at = `${open.id}/${wordKey(word)}`
  const [step, setStep] = useState<{ at: string; step: PictureStep } | null>(null)
  const adding = pictures && step?.at === at ? step.step : null
  const add = (s: PictureStep | null) => setStep(s && { at, step: s })
  useEffect(() => { if (adding) { usePopup.setState({ adding: true, pinned: true }); return () => usePopup.setState({ adding: false }) } }, [adding])
  useKnownWords((s) => s.words) // a form may get a status of its own
  const box = useRef<HTMLElement>(null)
  useTakesPictures(pictures && !sample ? word : null, () => box.current?.closest('.word-pop') ?? null, () => add(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useCallback((name: string) => { findExactly(name).then((e) => { if (e) usePopup.getState().show(depth, { ...open, pick: 0, found: [{ scan: { ...open.found[open.pick].scan, word: name, forms: undefined, of: undefined }, entry: e, led: true }] }, true); else useApp.getState().toast(`None of the dictionaries has “${name}”.`) }, useApp.getState().fail) }, [open, depth])
  const sources = useMemo(() => {
    const all = missing || !own ? [] : sourcesOf({ dictionaries, word, found: own, look, quiet, whole: oneDict })
    // A page of its own for what only gives the pitch comes last.
    return oneDict ? [...all.filter((x) => !x.bare), ...all.filter((x) => x.bare)] : all
  }, [missing, own, dictionaries, word, look, quiet, oneDict])
  const [turned, setTurned] = useState({ at, n: 0 })
  const page = turned.at === at && turned.n < sources.length ? turned.n : 0
  const shown = useMemo(() => (oneDict ? sources.slice(page, page + 1) : sources), [oneDict, sources, page])
  const bar = oneDict && sources.length > 0 && <DictBar sources={sources} at={page} go={(n) => setTurned({ at, n })} />
  const actions = <Actions open={open} own={own} adding={!!adding} auto={!!auto} onAdd={() => add(adding ? null : 'menu')} quiet={quiet}>{quiet && children}</Actions>
  const image = src && <WordImage key={src} word={word.word} src={src} from={(had ?? auto)?.from} />
  const others = open.found.length > 1 && !missing
  const panel = adding && <PicturePanel key={at} word={word} meaning={word.meaning} had={had} auto={!!auto} step={adding} onStep={add} onDone={() => add(null)}
    onWeb={(site, text) => { usePopup.setState({ picking: { word: { word: word.word, kana: word.kana }, site, text } }); usePopup.getState().close() }} />
  if (quiet) {
    return (
      <>
        <header ref={box} className="quiet-head">
          <div className="word-pop-head" data-above={layout === 'above' || undefined}>
            {layout === 'above' ? <HeadAbove word={word} {...levelForms(open)} /> : <><strong lang="ja">{word.word}</strong><Readings word={word} /></>}
            <WordForm forms={scan.forms} />
          </div>
          <div className="quiet-side">
            {actions}
            {others && !hide.includes('others') && (
              <div className="quiet-more" role="group" aria-label="Other words here" data-no-scan>
                {open.found.map((f, i) => i !== open.pick && <button key={wordKey(f.entry.word) + i} type="button" lang="ja" onClick={() => usePopup.getState().choose(depth, i)}>{chipName(open.found, f)}</button>)}
              </div>
            )}
          </div>
        </header>
        {panel}
        {adding !== 'search' && (
          <div className="quiet-body" data-picture-soon={soon}>
            {!missing && image}
            {missing && <Missing open={open} depth={depth} />}
            {!sure && <p className="quiet">Several words sound like this. This is the most common one.</p>}
            {word.meaning && englishPlace(dictionaries) === 'head' && <p data-def={ENGLISH}>{word.meaning}</p>}
            {!missing && <Definitions key={wordKey(word)} word={word} found={own} look={look} sources={shown} />}
          </div>
        )}
        {adding !== 'search' && <div className="word-pop-foot quiet-foot"><KnownPicker {...levelForms(open)} keys missing={missing} cry={scan.cry} />{bar}</div>}
      </>
    )
  }
  return (
    <>
      <header ref={box}>
        <div className="word-pop-head">
          <strong lang="ja">{word.word}</strong>
          <Readings word={word} />
          <WordForm forms={scan.forms} />
        </div>
        {actions}
      </header>
      {panel}
      {adding !== 'search' && <>
      {others && (
        <div className="word-pop-more" role="group" aria-label="Words here" data-no-scan>
          {open.found.map((f, i) => <button key={wordKey(f.entry.word) + i} type="button" lang="ja" aria-pressed={i === open.pick} onClick={() => usePopup.getState().choose(depth, i)}>{chipName(open.found, f)}</button>)}
        </div>
      )}
      <FuriganaPicker forms={furiganaForms(open)} />
      <div className="word-body" data-picture-soon={soon}>
        <div className="word-body-text">
      {missing && <Missing open={open} depth={depth} />}
      {!sure && <p className="quiet">Several words sound like this. This is the most common one.</p>}
      {word.meaning && englishPlace(dictionaries) === 'head' && <p data-def={ENGLISH}>{word.meaning}</p>}
      {bar}
      {!missing && <Definitions key={wordKey(word)} word={word} found={own} look={look} sources={shown} />}
        </div>
        {image}
      </div>
      </>}
      <div className="word-pop-foot">
        {children}
        {adding !== 'search' && <KnownPicker {...levelForms(open)} keys missing={missing} cry={scan.cry} />}
      </div>
    </>
  )
}

/** Room for a picture that is still looked for or loading: it can't change the side of the word anymore once it is there. */
function toCome(el: HTMLElement): number {
  const body = el.querySelector<HTMLElement>('.quiet-body, .word-body')
  const img = body?.querySelector<HTMLImageElement>('.word-image img')
  if (!body || (img ? img.complete : body.dataset.pictureSoon === undefined)) return 0
  const { pictureSize, popupText } = useApp.getState().settings
  return popupText * pictureRoom({ width: body.clientWidth, height: body.clientHeight }, pictureSize === 'wide', parseFloat(getComputedStyle(document.documentElement).fontSize))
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
      const { up, ...at } = placeAt(rows, el.offsetWidth, el.scrollHeight + 2, { width: innerWidth, height: innerHeight }, isVertical(where.root), useApp.getState().settings.popupHeight, side.current?.id === id ? side.current.up : undefined, el.scrollHeight + 2 + toCome(el), where.root.closest('.watch-subs')?.getBoundingClientRect())
      side.current = { id, up }
      setPos((p) => (p && p.left === at.left && p.top === at.top && p.maxHeight === at.maxHeight ? p : at))
      const high = (s: string) => el.querySelector(`.word-pop-foot ${s}`)?.getBoundingClientRect().height ?? 0
      const [say, status] = [high('> .word-pop-say'), high('> .known-picker')]
      const tight = say > 0 && say + status > at.maxHeight * 0.4
      const now = Math.round(el.querySelector('.quiet-foot')?.getBoundingClientRect().height ?? (tight ? 0 : say) + status)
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
  const quiet = useApp((s) => s.settings.popupLayout !== 'full')
  const host = getHost()
  const busy = useSpeaking((s) => (s.key ? s.state : null))
  const [hear, practice] = [useShortcutName('hearSentence'), useShortcutName('practiceSentence')]
  if (!host?.hear && !host?.practice) return null
  if (quiet) {
    return (
      <span className="quiet-say">
        {host.hear && <IconButton label={busy === 'say' ? 'Stop' : busy === 'wait' ? 'Getting ready' : 'Hear the sentence'} shortcut="hearSentence" disabled={busy === 'practice'} onClick={() => void host.hear?.(cue)}>{busy === 'say' ? <Square size={15} aria-hidden /> : <AudioLines size={17} aria-hidden />}</IconButton>}
        {host.practice && <IconButton className="quiet-mic" label={busy === 'practice' ? 'Getting ready' : 'Practice the sentence'} shortcut="practiceSentence" disabled={busy === 'practice'} onClick={() => void host.practice?.(cue)}><Mic size={17} aria-hidden /></IconButton>}
      </span>
    )
  }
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
    /** Text of a pop-up, where words are only looked up with the key unless the setting says otherwise. */
    const readOnly = (target: Element | null | undefined) => !useApp.getState().settings.popupInside && !!target?.closest('.word-pop')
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
      if (!area || !(held || (!readOnly(area) && trigger() === 'hover' && area.dataset.scan === 'hover'))) return
      rest = window.setTimeout(() => void look(target, 'point'), held ? 15 : REST)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openMenu()) { e.stopPropagation(); e.preventDefault(); return openMenu()!.hidePopover() }
      if ((e.key === 'Escape' || (!isTyping(e.target) && isShortcut('stop', e))) && state().stack.length) {
        e.stopPropagation()
        e.preventDefault()
        token++
        return state().close(state().stack.length - 1)
      }
      const points = modifierOf(e) ? holds('pointWord', { shiftKey: e.key === 'Shift', ctrlKey: e.key === 'Control', altKey: e.key === 'Alt', metaKey: e.key === 'Meta' }) : isShortcut('pointWord', e)
      if (points && !e.repeat && !isTyping(e.target) && !steppedHere()) void look(document.elementFromPoint(x, y), 'point')
    }
    const click = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (picking.justPicked()) return void usePopup.setState({ pinned: true }) // let go of outside the pop-up
      // A button may be gone by now, because of this very click.
      const within = (what: string) => e.composedPath().some((n) => n instanceof Element && n.matches(what))
      if (within('.word-pop') && (!target?.closest('[data-scan]') || readOnly(target))) return void usePopup.setState({ pinned: true })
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
