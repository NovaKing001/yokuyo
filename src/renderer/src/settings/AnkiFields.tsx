import { useEffect, useId, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { ANKI_MARKERS, BOLD_SENTENCE, dictionaryMarker, fieldProblems, type MarkerGroup } from '@shared/anki'
import { Button } from '@/components/ui'
import { useApp } from '@/store/app'

const GROUPS: [MarkerGroup, string][] = [['word', 'The word'], ['definition', 'Definitions'], ['line', 'The line']]

/** One field: whatever is typed goes on the card, and the menu puts in what Yokuyo fills in. */
function Field({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => Promise<unknown> }) {
  const id = useId()
  const all = useApp((s) => s.dictionaries)
  const dictionaries = all.filter((d) => d.enabled)
  const box = useRef<HTMLTextAreaElement>(null)
  /** where the cursor was, once there was one */
  const caret = useRef<[number, number] | null>(null)
  const [text, setText] = useState(value)
  // It can change from outside: filled in anew, or undone.
  useEffect(() => { setText((t) => { if (t !== value) caret.current = null; return value }) }, [value])
  const save = (v: string) => { if (v !== value) void onChange(v) }
  const insert = (what: string) => {
    const el = box.current!
    const [from, to] = caret.current ?? [text.length, text.length]
    const next = text.slice(0, from) + what + text.slice(to)
    setText(next)
    save(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(from + what.length, from + what.length) })
  }
  const problems = fieldProblems(text, dictionaries)
  return (
    <div className="anki-field">
      <label htmlFor={id}>{name}</label>
      <div className="anki-field-box">
        <textarea ref={box} id={id} rows={1} spellCheck={false} autoComplete="off" value={text} aria-describedby={problems.length ? `${id}-p` : undefined}
          onSelect={(e) => { caret.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd] }} onChange={(e) => setText(e.target.value)} onBlur={() => save(text)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }} />
        <span className="anki-field-add" data-tip="Add something Yokuyo fills in">
          <Plus size={18} aria-hidden />
          <select aria-label={`Add to ${name}`} value="" onChange={(e) => insert(e.target.value)}>
            <option value="" disabled hidden />
            {GROUPS.map(([group, title]) => (
              <optgroup key={group} label={title}>
                {group === 'line' && <option value={BOLD_SENTENCE}>Sentence with the word in bold</option>}
                {ANKI_MARKERS.filter((m) => m.group === group).map((m) => <option key={m.name} value={`{${m.name}}`}>{m.label}</option>)}
                {group === 'definition' && dictionaries.filter((d) => d.builtIn || d.entries).map((d) => <option key={d.id} value={`{${dictionaryMarker(d.title)}}`}>{d.builtIn ? `Only the English meaning (${d.title})` : `Only ${d.title}`}</option>)}
              </optgroup>
            ))}
          </select>
        </span>
      </div>
      {problems.length > 0 && <p id={`${id}-p`} className="quiet">{problems.join(' ')}</p>}
    </div>
  )
}

/** What goes in each field of the note type. */
export function AnkiFields({ fields, values, onChange, onSuggest }: { fields: string[]; values: Record<string, string>; onChange: (field: string, v: string) => Promise<unknown>; onSuggest: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <fieldset className="anki-fields">
      <legend className="field-label">What goes in each field</legend>
      <p className="quiet">Type anything, also HTML or a single letter that your card looks for. The plus adds what Yokuyo fills in, such as {'{expression}'}. The names are those of Yomitan, so you can copy your fields from there.</p>
      {fields.map((f) => <Field key={f} name={f} value={values[f] ?? ''} onChange={(v) => onChange(f, v)} />)}
      <div className="row"><Button disabled={busy} tip="By the names of the fields and what your newest cards have in common. Your cards are only read." onClick={() => { setBusy(true); void onSuggest().finally(() => setBusy(false)) }}>{busy ? 'Looking at your cards' : 'Suggest from my cards'}</Button></div>
    </fieldset>
  )
}
