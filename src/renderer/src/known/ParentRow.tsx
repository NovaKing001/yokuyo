import { useEffect, useMemo, useState } from 'react'
import { CornerLeftUp, Link2, Pencil, X } from 'lucide-react'
import type { KnownLevel } from '@shared/types'
import { findExactly } from '@/dictionary/WordDialog'
import { IconButton } from '@/components/ui'
import { isWord, parentOf } from '@/lib/known'
import { useApp } from '@/store/app'
import { markWord, useKnownWords, useLevel } from './marks'
import { followWord, leaveParent } from './parents'

/** `exact`: the form in the text, 食べた, when it can have a status of its own. */
interface Props { name: string; forms: string[]; exact?: string; look?: (word: string) => void; /** a word is being typed, so nothing may close */ onTyping?: (on: boolean) => void }

/** The word that this one takes its status from, and ways to change that. */
export function ParentRow({ name, forms, exact, look, onTyping }: Props) {
  const on = useApp((s) => s.settings.knownWords && s.settings.knownParents)
  const words = useKnownWords((s) => s.words)
  const key = forms.join('\t')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parent = useMemo(() => (words ? parentOf(words, forms) : null), [words, key])
  const found = useLevel(forms)
  const alone = !!exact && !!words && Object.hasOwn(words.own, exact)
  const [typing, setTyping] = useState(false)
  useEffect(() => { if (typing) { onTyping?.(true); return () => onTyping?.(false) } }, [typing, onTyping])
  if (!on || !words) return null
  if (typing) return <ParentBox name={name} forms={forms} had={parent?.word} onDone={() => setTyping(false)} />
  const own = !!found && !found.via
  const only = exact && (
    <button type="button" className="parent-only" aria-pressed={alone} lang="ja" data-tip={alone ? `Let ${exact} follow ${name} again` : `Give ${exact} a status of its own`}
      onClick={() => void markWord([exact], alone ? null : ((found?.level ?? 0) as KnownLevel))}><span lang="en">Only</span> {exact}</button>
  )
  return (
    <div className="parent-row" role="group" aria-label="Parent word" data-no-scan>
      {parent ? (
        <>
          <CornerLeftUp size={15} aria-hidden />
          <span>{own ? 'Parent' : 'Follows'}</span>
          {look ? <button type="button" className="parent-word" lang="ja" data-tip="Look it up" onClick={() => look(parent.word)}>{parent.word}</button> : <strong lang="ja">{parent.word}</strong>}
          {own && <button type="button" data-tip={`Show the status of ${parent.word} again`} onClick={() => void followWord(name, forms, parent.word)}>Follow it</button>}
          <IconButton label="Change the parent word" onClick={() => setTyping(true)}><Pencil size={14} /></IconButton>
          <IconButton label="Remove the parent word" onClick={() => void leaveParent(name, forms)}><X size={15} /></IconButton>
        </>
      ) : <button type="button" data-tip="Share the status of another word" onClick={() => setTyping(true)}><Link2 size={15} aria-hidden />Link to a parent word</button>}
      {only}
    </div>
  )
}

function ParentBox({ name, forms, had, onDone }: { name: string; forms: string[]; had?: string; onDone: () => void }) {
  const [text, setText] = useState(had ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const word = text.trim()
    if (busy) return
    if (!word || word === had) return onDone()
    setBusy(true)
    try {
      const e = isWord(word) ? await findExactly(word) : null
      if (!e) return setError(`No dictionary has “${word}”.`)
      // Typed in kana, it is the usual spelling that has the status.
      const parent = [e.word.word, ...(e.word.also ?? [])].includes(word) ? word : e.word.word
      if (await followWord(name, forms, parent)) onDone()
    } catch (e) { useApp.getState().fail(e) } finally { setBusy(false) }
  }
  return (
    <form className="parent-row parent-box" data-no-scan onSubmit={(e) => { e.preventDefault(); void save() }}>
      <CornerLeftUp size={15} aria-hidden />
      <input type="text" autoFocus lang="ja" aria-label={`Parent word of ${name}`} placeholder="Dictionary form" spellCheck={false} maxLength={40} value={text} onChange={(e) => { setText(e.target.value); setError('') }} />
      <button type="submit" disabled={busy}>Save</button>
      <button type="button" onClick={onDone}>Cancel</button>
      {error && <span className="is-error" role="alert">{error}</span>}
    </form>
  )
}
