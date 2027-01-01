import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { FileText } from 'lucide-react'
import { KNOWN_LEVELS, knownName } from '@shared/known'
import type { KnownLevel } from '@shared/types'
import { readWordList, type ListFile, type ListWord } from '@shared/word-list'
import { Button, Dialog, Select } from '@/components/ui'
import { plural } from '@/lib/format'
import { markOf } from '@/lib/known'
import { useApp } from '@/store/app'
import { CleanedList } from './Cleaned'
import { cleanWords } from './clean'
import { takeFiles } from './drop'

/** More than these would only make the window slow. */
const SHOWN = 300
const USUAL: KnownLevel = 5
/** The best known first, and the ignored ones last. */
const LEVELS = KNOWN_LEVELS.filter((l) => l.level !== 0).sort((a, b) => b.level - a.level)

/** Undo for the last change to the list, for as long as its message stands. */
const undo = { label: 'Undo', run: () => void window.yokuyo.known.undoList().catch(useApp.getState().fail) }
export async function forgetList(): Promise<void> {
  const { toast, fail } = useApp.getState()
  try { await window.yokuyo.known.forgetList(); toast('Your list is gone', 'info', undo) } catch (e) { fail(e) }
}

/** Known words from a text that is pasted, or from a file. Everything is shown before it is added. */
export function WordListDialog({ onClose }: { onClose: () => void }) {
  const { settings: { knownNames: names }, toast, fail } = useApp()
  const [text, setText] = useState('')
  const [file, setFile] = useState<{ name: string; files: ListFile[] } | null>(null)
  const [column, setColumn] = useState<number>()
  const [status, setStatus] = useState<KnownLevel | 'list'>('list')
  const [busy, setBusy] = useState(false)
  const pasted = useDeferredValue(text)
  const list = useMemo(() => readWordList(file?.files ?? [{ name: '', text: pasted }], column), [file, pasted, column])
  // Which of them are only pieces around a word. They are added all the same, and count for the word if the list doesn't have it.
  const [pieces, setPieces] = useState<[string, string][]>([])
  useEffect(() => {
    let gone = false
    setPieces([])
    if (!list.words.length || list.asbplayer) return
    const have = new Set(list.words.map((w) => w.word))
    const t = setTimeout(() => void cleanWords([...have]).then((found) => { if (!gone) setPieces([...found].filter(([, word]) => !have.has(word))) }, fail), 400)
    return () => { gone = true; clearTimeout(t) }
  }, [list, fail])
  const own = list.words.some((w) => w.level !== null)
  const level = (w: ListWord): KnownLevel => (status === 'list' ? w.level ?? USUAL : status)
  const choose = useCallback(async (path?: string) => {
    setBusy(true)
    try {
      const next = await window.yokuyo.known.readList(path)
      if (next) { setFile(next); setColumn(undefined); setStatus('list') }
    } catch (e) { fail(e) } finally { setBusy(false) }
  }, [fail])
  useEffect(() => takeFiles((paths) => void choose(paths[0])), [choose])
  const add = async () => {
    setBusy(true)
    try {
      const r = await window.yokuyo.known.addList(list.words.map((w) => [w.word, level(w)]))
      onClose()
      toast(`Added ${plural(r.words, 'word')}${r.fresh < r.words ? `, ${r.fresh.toLocaleString()} of them new` : ''}`, 'good', undo)
    } catch (e) { fail(e); setBusy(false) }
  }
  const count = list.asbplayer ? 0 : list.words.length
  const each = LEVELS.flatMap((l) => { const n = list.words.filter((w) => level(w) === l.level).length; return n ? [`${n.toLocaleString()} ${knownName(names, l.level)}`] : [] })
  const anything = !!file || !!pasted.trim()
  return (
    <Dialog title="Add known words" onClose={onClose} className="word-list" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!count || busy} onClick={add}>{count ? `Add ${plural(count, 'word')}` : 'Add words'}</Button></>}>
      {file
        ? <div className="tool"><div><strong><FileText size={18} aria-hidden /> {file.name}</strong></div><Button variant="plain" onClick={() => { setFile(null); setColumn(undefined) }}>Use another list</Button></div>
        : (
          <>
            <label className="field"><span className="field-label">Words</span>
              <textarea data-autofocus lang="ja" rows={7} value={text} spellCheck={false} placeholder="Paste your words here: one per line, with commas between them, or copied from a spreadsheet" onChange={(e) => { setText(e.target.value); setColumn(undefined) }} /></label>
            <div className="tool"><div><span className="quiet">Or a text file, a CSV, or a list from Migaku (.json or .zip). You can also drop it here.</span></div><Button disabled={busy} onClick={() => choose()}>Choose a file</Button></div>
          </>
        )}
      {list.asbplayer
        ? <p role="status">This list is from asbplayer. Close this window and press the button beside asbplayer instead. Yokuyo then reads the dictionary forms in it too.</p>
        : anything && (
          <>
            {list.columns.length > 1 && <Select label="Column with the words" value={String(list.column)} onChange={(v) => setColumn(Number(v))} options={list.columns.map((c, i) => ({ value: String(i), label: [c.name || `Column ${i + 1}`, c.sample].filter(Boolean).join(': ') }))} />}
            {count > 0 && <Select label="Status" value={String(status === 'list' && !own ? USUAL : status)} onChange={(v) => setStatus(v === 'list' ? 'list' : Number(v) as KnownLevel)}
              options={[...(own ? [{ value: 'list', label: 'As in the list' }] : []), ...LEVELS.map((l) => ({ value: String(l.level), label: knownName(names, l.level) }))]} />}
            <div className="word-list-found" role="status">
              <strong>{count ? plural(count, 'word') : 'No Japanese words in this list'}</strong>
              {each.length > 1 && <span className="quiet">{each.join(', ')}</span>}
            </div>
            {count > 0 && <ul className="word-list-words" lang="ja" tabIndex={0} aria-label="Words in this list">{list.words.slice(0, SHOWN).map((w) => <li key={w.word} data-known={markOf(level(w), true)}>{w.word}</li>)}{count > SHOWN && <li lang="en" className="quiet">and {(count - SHOWN).toLocaleString()} more</li>}</ul>}
            {pieces.length > 0 && (
              <details className="anki-more"><summary>{plural(pieces.length, 'word')} with endings</summary>
                <p className="quiet">These are pieces of text. Each counts for the word in it.</p>
                <CleanedList of={pieces} status={false} />
              </details>
            )}
            {list.skipped.unknown > 0 && <p className="quiet">Left out because the list calls them unknown: {plural(list.skipped.unknown, 'word')}.</p>}
            {list.skipped.foreign > 0 && <p className="quiet">Left out because they are of other languages: {plural(list.skipped.foreign, 'word')}.</p>}
            {list.out.length > 0 && (
              <details className="anki-more"><summary>{plural(list.out.length, 'entry', 'entries')} left out</summary>
                <p className="quiet">These are not Japanese, or longer than a word.</p>
                <ul className="word-list-words" lang="ja">{list.out.slice(0, SHOWN).map((w) => <li key={w}>{w}</li>)}</ul>
              </details>
            )}
          </>
        )}
    </Dialog>
  )
}
