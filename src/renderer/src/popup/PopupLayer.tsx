import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookmarkCheck, BookmarkPlus, BookOpen, SquareStack, Volume2 } from 'lucide-react'
import type { AnkiWord, Cue, DictWord, WordEntry } from '@shared/types'
import { Dialog, IconButton, useTopDialog } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { Definitions } from '@/dictionary/Definitions'
import { KanaMarks } from '@/dictionary/KanaMarks'
import { englishPlace, hasAccent, openOwn, spellingsOf, useOwn } from '@/dictionary/own'
import { WordCard } from '@/dictionary/WordCard'
import { findExactly } from '@/dictionary/WordDialog'
import { hearSynthetic, recordingOf, wholeWord, wordKey, wordPattern } from '@/dictionary/words'
import { play } from '@/lessons/sound'
import { engine, useAwake } from '@/lib/engine'
import { isTyping } from '@/lib/hooks'
import { cardOf } from '@/lib/review'
import { isShortcut, holds, modifierOf } from '@/lib/shortcuts'
import { pickText } from '@/lib/wordgraph'
import { saveWord, unsaveWord, useSaved } from '@/review/due'
import { usePart } from '@/lib/parts'
import { useApp } from '@/store/app'
import { KnownPicker } from '@/known/KnownPicker'
import { toggleKnown } from '@/known/marks'
import { pointAt, rangesOf, rowsOf } from './point'
import { getHost, lookUpAt, usePopup, type Open } from './store'

/** Time to get from the word into its explanation. */
const GRACE = 350
/** The pointer has to rest this long, so that passing over a line opens nothing. */
const REST = 70

/** In Anki's way: 食[た]べる. Kana at both ends stay outside. */
export function furiganaOf({ word, kana }: Pick<DictWord, 'word' | 'kana'>): string {
  if (!kana || word === kana || !/[\p{Script=Han}々]/u.test(word)) return word
  let a = 0
  while (a < word.length && word[a] === kana[a]) a++
  let b = 0
  while (b < word.length - a && b < kana.length - a && word[word.length - 1 - b] === kana[kana.length - 1 - b]) b++
  return `${word.slice(0, a)}${a ? ' ' : ''}${word.slice(a, word.length - b)}[${kana.slice(a, kana.length - b)}]${word.slice(word.length - b)}`
}

/** What a card about this word holds. */
function ankiWord({ found, pick, where, cue }: Open): AnkiWord {
  const { scan, entry: { word } } = found[pick]
  const before = (n: number) => where.from + n
  // Line breaks are left out of the sentence on the card.
  const breaks = (n: number) => (cue?.text.slice(0, n).match(/\n/g) ?? []).length
  const at: [number, number] | undefined = cue ? [before(scan.from) - breaks(before(scan.from)), before(scan.to) - breaks(before(scan.to))] : undefined
  return {
    word: word.word, kana: word.kana, furigana: furiganaOf(word), accents: word.accents, patterns: word.accents.map((a) => wordPattern(word, a)), meaning: word.meaning, spellings: spellingsOf(word), at,
  }
}
/** Makes a card for the word that is open; false when there is none. */
export function sendOpenWord(check?: boolean): boolean {
  const { stack } = usePopup.getState()
  const top = stack.at(-1)
  // A word met inside a definition still belongs to the line that led there.
  const cue = stack.find((o) => o.cue)?.cue
  const card = getHost()?.card
  if (!top || !cue || !card) return false
  void card({ word: { ...ankiWord(top), ...(top.cue ? {} : { at: undefined }) }, cue, check })
  return true
}

/** The word as its entry has it, and as it stands in the text. */
const knownForms = ({ found, pick }: Open): string[] => { const { scan, entry: { word } } = found[pick]; return [...new Set([word.word, scan.word, ...(word.also ?? [])])] }
/** The word that is open counts as known, or not any more; false when there is none. */
export function markOpenWord(): boolean {
  const top = usePopup.getState().stack.at(-1)
  if (!top) return false
  void toggleKnown(top.found[top.pick].entry.word.word, knownForms(top))
  return true
}

/** The word as the daily review keeps it: where it was found, with its endings. */
async function reviewCard({ found, pick, where }: Open, cue: Cue) {
  const text = await engine.analyzeText(cue.text.replace(/\s*\n\s*/g, ' '))
  const { scan } = found[pick]
  // The line for the review has a space for each line break, just as long.
  let at = 0
  const inside = text.tokens.flatMap((t, i) => { const a = at; at += t.surface.length; return a < where.from + scan.to && at > where.from + scan.from ? [i] : [] })
  if (!inside.length) return null
  const range = wholeWord(text, { from: inside[0], to: inside[inside.length - 1] })
  return { range, card: cardOf(pickText(text, range), text.tokens.slice(range.from, range.to + 1).map((t) => t.reading).join('')) }
}

function Actions({ open }: { open: Open }) {
  const { fail, toast, settings, voice, refreshVoice } = useApp()
  const { word } = open.found[open.pick].entry
  const host = getHost()
  const route = useApp((s) => s.route.name)
  const lined = usePopup((s) => s.stack.some((o) => o.cue))
  const [card, setCard] = useState<Awaited<ReturnType<typeof reviewCard>>>(null)
  const saved = useSaved(card?.card ?? null)
  const review = usePart('review')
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
      const { cue } = open
      await saveWord(card.card, { mediaId: host.mediaId, cueId: cue.id, cueText: cue.text, cueStart: cue.start, cueEnd: cue.end, range: card.range })
      const far = useApp.getState().items.find((i) => i.id === host.mediaId)?.watchOnly
      if (far) await window.yokuyo.jellyfin.prepare(host.mediaId)
      toast(far ? `${word.word} will be in your review once its sound is here from Jellyfin` : `${word.word} is in your daily review`, 'good')
    } catch (e) { fail(e) }
  }
  return (
    <div className="word-pop-actions" data-no-scan>
      {hasAccent(word) && <IconButton label="Hear it" onClick={hear}><Volume2 size={18} /></IconButton>}
      {card && review && <IconButton label={saved ? 'Take it out of your review' : 'Save to review'} pressed={saved} onClick={keep}>{saved ? <BookmarkCheck size={18} /> : <BookmarkPlus size={18} />}</IconButton>}
      {lined && host?.card && settings.anki.enabled && settings.anki.wordCards && <IconButton label="Make an Anki card" shortcut={route === 'watch' ? 'ankiCard' : 'ankiLine'} onClick={() => sendOpenWord()}><SquareStack size={18} /></IconButton>}
      <IconButton label="Whole entry" onClick={() => { usePopup.setState({ entry: open.found[open.pick].entry }); usePopup.getState().close() }}><BookOpen size={18} /></IconButton>
    </div>
  )
}

function Card({ open, depth }: { open: Open; depth: number }) {
  const { entry } = open.found[open.pick]
  const { word, sure } = entry
  const dictionaries = useApp((s) => s.dictionaries)
  const own = useOwn(word)
  const look = (name: string) => { findExactly(name).then((e) => { if (e) usePopup.getState().show(depth, { ...open, pick: 0, found: [{ scan: open.found[open.pick].scan, entry: e }] }, true); else useApp.getState().toast(`None of the dictionaries has “${name}”.`) }, useApp.getState().fail) }
  return (
    <>
      <header>
        <div className="word-pop-head">
          <strong lang="ja">{word.word}</strong>
          {word.kana && <span className="word-pop-kana">{hasAccent(word) ? word.accents.slice(0, 3).map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>) : word.kana !== word.word && <span lang="ja">{word.kana}</span>}</span>}
        </div>
        <Actions open={open} />
      </header>
      {open.found.length > 1 && (
        <div className="word-pop-more" role="group" aria-label="Words here" data-no-scan>
          {open.found.map((f, i) => <button key={wordKey(f.entry.word) + i} type="button" lang="ja" aria-pressed={i === open.pick} onClick={() => usePopup.getState().choose(depth, i)}>{f.entry.word.word}</button>)}
        </div>
      )}
      <KnownPicker forms={knownForms(open)} />
      {!sure && <p className="quiet">Several words sound like this. This is the most common one.</p>}
      {word.meaning && englishPlace(dictionaries) === 'head' && <p>{word.meaning}</p>}
      <Definitions key={wordKey(word)} word={word} found={own} look={look} />
    </>
  )
}

function Panel({ open, depth, dialog }: { open: Open; depth: number; dialog: HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null)
  const { scan } = open.found[open.pick]
  useLayoutEffect(() => { if (!box.current?.matches(':popover-open')) box.current?.showPopover() }, [dialog])
  useLayoutEffect(() => {
    const el = box.current!
    const place = () => {
      const rows = rowsOf(rangesOf(open.where.pieces, open.where.from + scan.from, open.where.from + scan.to))
      if (!rows.length) return
      const top = Math.min(...rows.map((r) => r.top))
      const bottom = Math.max(...rows.map((r) => r.bottom))
      const h = el.scrollHeight + 2
      const limit = Math.min(innerHeight * 0.55, 480)
      const above = top - 14
      const below = innerHeight - bottom - 14
      const want = Math.min(h, limit)
      // Above a subtitle, below a word in a text: wherever it fits.
      const up = below < want && above > below
      const maxHeight = Math.max(120, Math.min(limit, up ? above : below))
      setPos({ left: Math.max(8, Math.min(rows[0].left - 12, innerWidth - el.offsetWidth - 8)), top: up ? top - Math.min(h, maxHeight) - 8 : bottom + 8, maxHeight })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el.firstElementChild!)
    return () => ro.disconnect()
  }, [open, scan])
  return (
    <div ref={box} popover="manual" className="word-pop" role="dialog" aria-label={open.found[open.pick].entry.word.word} data-depth={depth} style={pos ?? { visibility: 'hidden' }}>
      <div className="word-pop-in"><Card open={open} depth={depth} /></div>
    </div>
  )
}

/** Marks the words that are open where they stand. */
function useMarks(stack: Open[]) {
  useEffect(() => {
    const ranges = stack.flatMap((o) => { const { scan } = o.found[o.pick]; return rangesOf(o.where.pieces, o.where.from + scan.from, o.where.from + scan.to) })
    if (ranges.length) CSS.highlights.set('looked-up', new Highlight(...ranges))
    return () => void CSS.highlights.delete('looked-up')
  }, [stack])
}

/** Listens for the pointer over Japanese text, and shows what the dictionaries say. Only there while the setting is on. */
export function PopupLayer() {
  const stack = usePopup((s) => s.stack)
  const entry = usePopup((s) => s.entry)
  const dialog = useTopDialog()
  const fail = useApp((s) => s.fail)
  useMarks(stack)
  useAwake(stack.length > 0 || !!entry)
  // Whatever is open belongs to what was on top before.
  useEffect(() => usePopup.getState().close(), [dialog])

  useEffect(() => {
    let rest = 0
    let leave = 0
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
        if (how === 'point' && found.length) {
          // The first look-up takes a moment, and the pointer may have gone on since.
          const now = pointAt(x, y, document.elementFromPoint(x, y))
          const at = now && now.root === where.root ? now.from + now.at : -1
          if (!found.some(({ scan }) => at >= where.from + scan.from && at < where.from + scan.to)) return
        }
        if (!found.length) {
          if (how === 'click') useApp.getState().toast('The dictionaries don’t have this word. Names and new words are often missing.')
          return
        }
        const cueId = where.root.dataset.scanCue
        state().show(depth, { found, pick: 0, where, cue: cueId === undefined ? undefined : getHost()?.cue(cueId) }, how === 'click')
      } catch (e) { fail(e) }
    }
    /** Closes what the pointer has left: everything deeper than the panel it is in. */
    const settle = (target: Element | null) => {
      clearTimeout(leave)
      const { stack: open, pinned } = state()
      if (!open.length) return
      const panel = target?.closest<HTMLElement>('.word-pop')
      const keep = panel ? +panel.dataset.depth! + 1 : 0
      const onWord = open.findIndex((o) => rowsOf(rangesOf(o.where.pieces, o.where.from + o.found[o.pick].scan.from, o.where.from + o.found[o.pick].scan.to)).some((r) => x >= r.left && x <= r.right && y >= r.top - 10 && y <= r.bottom + 10))
      const stay = Math.max(keep, onWord + 1)
      if (stay >= open.length || (pinned && stay === 0)) return
      leave = window.setTimeout(() => state().close(stay), GRACE)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || (e.clientX === x && e.clientY === y)) return
      x = e.clientX
      y = e.clientY
      const target = e.target instanceof Element ? e.target : null
      settle(target)
      clearTimeout(rest)
      if (e.buttons) return
      const area = target?.closest<HTMLElement>('[data-scan]')
      const held = holds('pointWord', e)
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
      if (modifierOf(e) && holds('pointWord', { shiftKey: e.key === 'Shift', ctrlKey: e.key === 'Control', altKey: e.key === 'Alt' }) && !e.repeat && !isTyping(e.target)) void look(document.elementFromPoint(x, y), 'point')
    }
    const click = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('.word-pop') && !target.closest('[data-scan]')) return void usePopup.setState({ pinned: true })
      const area = target?.closest<HTMLElement>('[data-scan]')
      const own = target?.closest('.word-pop [data-scan] button')
      if (area?.dataset.scan === 'hover' && !own && getSelection()?.isCollapsed !== false) {
        x = e.clientX
        y = e.clientY
        if (pointAt(x, y, target)) return void look(target, 'click')
      }
      if (!target?.closest('.word-pop') && !target?.closest('.toasts')) { token++; state().close() }
    }
    // A page that scrolls takes the word away from under its explanation.
    const scroll = (e: Event) => { const [first] = state().stack; if (first && e.target instanceof Node && e.target.contains(first.where.root)) state().close() }
    const out = () => { clearTimeout(rest); settle(null) }
    addEventListener('pointermove', move, { passive: true })
    addEventListener('keydown', key, true)
    addEventListener('click', click)
    addEventListener('scroll', scroll, true)
    document.documentElement.addEventListener('pointerleave', out)
    return () => {
      clearTimeout(rest); clearTimeout(leave); token++
      removeEventListener('pointermove', move); removeEventListener('keydown', key, true); removeEventListener('click', click); removeEventListener('scroll', scroll, true)
      document.documentElement.removeEventListener('pointerleave', out)
      state().close()
    }
  }, [fail])

  const panels = stack.map((o, i) => <Panel key={i} open={o} depth={i} dialog={dialog} />)
  return (
    <>
      {dialog ? createPortal(panels, dialog) : panels}
      {entry && <EntryDialog entry={entry} />}
    </>
  )
}

function EntryDialog({ entry: first }: { entry: WordEntry }) {
  const fail = useApp((s) => s.fail)
  const toast = useApp((s) => s.toast)
  const [entry, setEntry] = useState(first)
  const close = () => { usePopup.setState({ entry: null }); getHost()?.release?.() }
  const open = (w: DictWord) => { engine.wordEntry({ surface: w.word, reading: w.kana }).then(async (e) => setEntry(e ?? { word: await openOwn(w), others: [], sure: true }), fail) }
  const look = (word: string) => { findExactly(word).then((e) => { if (e) setEntry(e); else toast(`None of the dictionaries has “${word}”.`) }, fail) }
  return <Dialog title="Dictionary" onClose={close} className="word-dialog"><WordCard word={entry.word} others={entry.others} sure={entry.sure} onOpen={open} onLook={look} /></Dialog>
}
