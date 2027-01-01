import { useEffect, useState } from 'react'
import { knownName } from '@shared/known'
import type { KnownWords, LineText, TextToken } from '@shared/types'
import { Button, Dialog } from '@/components/ui'
import { useKnownWords } from '@/known/marks'
import { missingIn } from '@/known/missing'
import { findLevel, formsOf, lineLevels, openedIn, rootOf, shownPhrase, wordHeads } from '@/lib/known'
import { plural } from '@/lib/format'
import { useApp } from '@/store/app'
import { readTexts } from './words'

/** What was marked in one step, the last one at the end. `toast`: the message that offers to undo it. */
interface Batch { words: string[]; toast?: number }
const batches: Batch[] = []
const MOST = 20
const app = useApp.getState

/** The words without a level, by their dictionary form, names at the end. Grammar words, numbers and single kana are nothing to mark. */
export function restOf(lines: LineText[], levels: KnownWords, missing?: (t: TextToken) => boolean): { word: string; name: boolean }[] {
  const out = new Map<string, boolean>()
  for (const line of lines) {
   const each = lineLevels(line, levels), opened = openedIn(line)
   wordHeads(line).forEach((h, i) => {
    const t = line.tokens[i]
    // An expression that was given “not seen” itself
    const o = shownPhrase(levels, opened?.[i])
    if (o) { if (each[i] === 0) out.set(o.word, false); return }
    const root = rootOf(levels, formsOf(t))
    const word = root ?? (t.dictionaryForm || t.surface)
    if (h !== i || t.kind === 'grammar' || t.kind === 'cry' || t.kind === 'number' || /^[ぁ-ゖァ-ヺー]$/.test(word) || out.has(word) || (opened ? each[i] : findLevel(levels, formsOf(t))) || (!root && missing?.(t))) return
    out.set(word, t.kind === 'name')
   })
  }
  return [...out].map(([word, name]) => ({ word, name })).sort((a, b) => +a.name - +b.name)
}

async function markAll(words: string[]): Promise<void> {
  const done: string[] = []
  try {
    for (const w of words) { await window.yokuyo.known.mark(w, 5); done.push(w) }
  } catch (e) { app().fail(e) }
  if (!done.length) return
  const batch: Batch = { words: done }
  batches.push(batch)
  if (batches.length > MOST) batches.shift()
  app().toast(`Marked ${plural(done.length, 'word')} as “${knownName(app().settings.knownNames, 5)}”`, 'good', { label: 'Undo', run: () => void undo(batch).catch(app().fail) })
  batch.toast = app().toasts.at(-1)?.id
}
/** Only what is still as it was marked: a level given since then stays. */
async function undo(batch: Batch): Promise<number> {
  const at = batches.indexOf(batch)
  if (at < 0) return 0
  batches.splice(at, 1)
  if (batch.toast !== undefined) app().dismissToast(batch.toast)
  const own = useKnownWords.getState().words?.own ?? {}
  const back = batch.words.filter((w) => own[w.normalize('NFKC')] === 5)
  for (const w of back) await window.yokuyo.known.mark(w, null)
  if (back.length) app().toast(`Took back ${plural(back.length, 'mark')}`)
  return back.length
}
/** Takes back the last marks made by MarkRest; false when there are none. */
export async function undoMarks(): Promise<boolean> {
  for (let b = batches.at(-1); b; b = batches.at(-1)) if (await undo(b)) return true
  return false
}

/** Asks which of the words without a level on this page are known, and marks them in one step. `texts`: what is on the page. */
export function MarkRest({ texts, onClose }: { texts: string[]; onClose: () => void }) {
  const on = useApp((s) => s.settings.knownWords)
  const names = useApp((s) => s.settings.knownNames)
  const levels = useKnownWords((s) => s.words)
  const [rest, setRest] = useState<{ word: string; name: boolean }[] | null>(null)
  const [out, setOut] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const ready = on && !!levels
  useEffect(() => {
    if (!ready) return
    let live = true
    readTexts(texts).then(async (lines) => {
      const missing = await missingIn(lines)
      const words = useKnownWords.getState().words
      if (!live || !words) return
      const found = restOf(lines, words, missing)
      setRest(found)
      setOut(new Set(found.filter((w) => w.name).map((w) => w.word)))
    }, (e) => { app().fail(e); onClose() })
    return () => { live = false }
    // Marks that change while it is open change nothing here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texts, ready])
  const mark = async (words: string[]) => { setBusy(true); await markAll(words); onClose() }
  const flip = (w: string) => { const next = new Set(out); if (!next.delete(w)) next.add(w); setOut(next) }
  if (!on) {
    return (
      <Dialog title="Mark the rest of this page?" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" data-autofocus onClick={() => void app().set({ knownWords: true })}>Turn on Known words</Button></>}>
        <p>Known words is off. With it on, Yokuyo keeps a status for each word, and you can mark words here.</p>
      </Dialog>
    )
  }
  // The page is analyzed already, so this takes no time that anybody would notice; a dialog for it would take the focus from the button below.
  if (!rest) return null
  if (!rest.length) return <Dialog title="Mark the rest of this page?" onClose={onClose} footer={<Button variant="solid" data-autofocus onClick={onClose}>Close</Button>}><p>Every word on this page has a status already.</p></Dialog>
  const words = rest.filter((w) => !out.has(w.word)).map((w) => w.word)
  return (
    <Dialog title="Mark the rest of this page?" onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="solid" data-autofocus disabled={!words.length || busy} onClick={() => void mark(words)}>Mark {words.length} as {knownName(names, 5)}</Button>
      </>
    }>
      <p>{rest.length === 1 ? 'This word has' : `These ${rest.length} words have`} no status yet. Click a word to leave it out{rest.some((w) => w.name) ? ', or to put a name back in' : ''}. Words you already marked stay as they are.</p>
      <ul className="rest-words" lang="ja">
        {rest.map(({ word }) => <li key={word}><button type="button" aria-pressed={!out.has(word)} disabled={busy} onClick={() => flip(word)}>{word}</button></li>)}
      </ul>
    </Dialog>
  )
}
