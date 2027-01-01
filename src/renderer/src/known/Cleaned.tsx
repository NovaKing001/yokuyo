import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { knownName } from '@shared/known'
import { Button, Dialog } from '@/components/ui'
import { findLevel, markOf } from '@/lib/known'
import { plural } from '@/lib/format'
import { useApp } from '@/store/app'
import { useKana, useKnownWords } from './marks'

/** More than anybody reads; the field finds the rest. */
const SHOWN = 200

/** Which pieces of text count for which word. `of`: each piece with its word. `status`: whether to show the one that the word has now */
export function CleanedList({ of, status = true }: { of: [piece: string, word: string][]; status?: boolean }) {
  const words = useKnownWords((s) => s.words)
  const names = useApp((s) => s.settings.knownNames)
  const [find, setFind] = useState('')
  const text = find.trim().normalize('NFKC')
  const hits = text ? of.filter(([piece, word]) => piece.includes(text) || word.includes(text)) : of
  return (
    <>
      {of.length > 12 && <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Find a word</span><input type="search" lang="ja" placeholder="Find a word" value={find} onChange={(e) => setFind(e.target.value)} /></label>}
      <ul className="cleaned-words">
        {hits.slice(0, SHOWN).map(([piece, word]) => {
          const level = status && words && findLevel(words, [word])?.level
          return <li key={piece}><span lang="ja">{piece}</span><span className="quiet">counts for</span><strong lang="ja" data-known={markOf(typeof level === 'number' ? level : null, true)}>{word}</strong>{typeof level === 'number' && <span className="quiet">{knownName(names, level)}</span>}</li>
        })}
      </ul>
      {hits.length > SHOWN && <p className="quiet">And {(hits.length - SHOWN).toLocaleString()} more. Type a word to find it.</p>}
      {!hits.length && <p className="quiet">Nothing here has “{text}” in it.</p>}
    </>
  )
}

/** In Settings, below the lists from asbplayer and Anki. */
export function Cleaned() {
  useKana(true)
  const words = useKnownWords((s) => s.words)
  const of = useMemo(() => Object.entries(words?.pieces ?? {}).flatMap(([word, list]) => list.map((piece): [string, string] => [piece, word])), [words?.pieces])
  const [open, setOpen] = useState(false)
  if (!of.length) return null
  const [piece, word] = of.find(([p]) => p.length < 6) ?? of[0]
  return (
    <div className="tool">
      <div><strong>Words with endings</strong><span className="quiet">{plural(of.length, 'piece')} of text in your lists count{of.length === 1 ? 's' : ''} for the word in {of.length === 1 ? 'it' : 'them'}, such as <span lang="ja">{piece}</span> for <span lang="ja">{word}</span>.</span></div>
      <Button onClick={() => setOpen(true)}>Show them</Button>
      {open && (
        <Dialog title="Words with endings" onClose={() => setOpen(false)} footer={<Button variant="solid" data-autofocus onClick={() => setOpen(false)}>Close</Button>}>
          <p>Lists from other programs have words together with their endings and particles. A piece only counts as long as the list has no status for the word itself, and of several pieces the best known one counts. Your lists stay as they are. To change a status, open the word and mark it.</p>
          <CleanedList of={of} />
        </Dialog>
      )}
    </div>
  )
}
