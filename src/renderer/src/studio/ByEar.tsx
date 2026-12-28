import { useMemo } from 'react'
import { Ear, Eye, EyeOff } from 'lucide-react'
import type { Cue } from '@shared/types'
import { Button, Switch } from '@/components/ui'
import { gaps, missedWords } from '@/lib/byear'
import { OTHER_WORDS } from '@/lib/heard'
import { pickText, wordsOf } from '@/lib/wordgraph'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'
import type { TakeView } from './controller'

/** Whether the text of the current line is out of sight. */
export function useHidden(): boolean {
  const c = useController()
  useApp((s) => s.settings.hideText)
  useStudio((s) => s.seen)
  return c.hidden(useStudio((s) => s.cues[s.index]))
}

export function toggleByEar() {
  const { settings, set, toast } = useApp.getState()
  const on = !settings.hideText
  void set({ hideText: on })
  toast(on ? 'By ear: the text stays hidden until you have said the line' : 'The text is back')
}

export function ByEarToggle() {
  const on = useApp((s) => s.settings.hideText)
  return (
    <button type="button" className="by-ear" aria-pressed={on} data-tip={on ? 'Show the text again' : 'Hide the text until you have said the line'} data-shortcut="byEar" onClick={toggleByEar}>
      <Ear size={15} aria-hidden />By ear
    </button>
  )
}
/** Shared by the Studio menu and the Settings page. */
export function ByEarSwitch() {
  const { settings: s, set } = useApp()
  return <Switch label="Practice by ear" hint="Hides the text until you have said the line, then shows which words you missed" checked={s.hideText} onChange={(v) => set({ hideText: v })} />
}

/** In place of the line while it is hidden. */
export function HiddenLine({ cue }: { cue: Cue }) {
  const c = useController()
  const mode = useApp((s) => s.settings.mode)
  return (
    <div className="lyric lyric-hidden">
      <p className="lyric-line"><EyeOff size={24} aria-hidden />{mode === 'karaoke' ? 'Speak along by ear' : 'Say what you hear'}</p>
      <p className="lyric-translation">{mode === 'karaoke' ? 'The text appears when you finish.' : mode === 'loop' ? 'The text stays hidden while you loop.' : 'The text appears once you have said it.'}<Button variant="plain" onClick={() => c.reveal(cue.id)}><Eye size={16} aria-hidden />Show it now</Button></p>
    </div>
  )
}

/** Tokens of the line on screen that were missed in the take on screen; null when it was not said by ear. */
export function useMissed(): Set<number> | null {
  const take = useStudio((s) => (s.phase === 'result' && s.take?.byEar ? s.take : null))
  const heard = useStudio((s) => (take ? s.heard.get(take) : undefined))
  return useMemo(() => (take?.line.text && !take.result.problem ? missedWords(take.line.text, take.result.morae, heard) : null), [take, heard])
}

/** What was missed of a line that was said without seeing it. */
export function MissedNote({ take }: { take: TakeView }) {
  const c = useController()
  const go = useApp((s) => s.go)
  const ready = useApp((s) => !!s.whisper?.active)
  const checking = useApp((s) => s.settings.checkWords)
  const heard = useStudio((s) => s.heard.get(take))
  const missed = useMissed()
  const { text } = take.line
  if (!text) return null
  if (heard?.state === 'listening') return <p className="heard is-waiting" role="status"><Ear size={16} aria-hidden />Checking which words you caught</p>
  if (!missed) return null
  const done = heard?.state === 'done' ? heard : null
  const all = wordsOf(text).length
  const lost = gaps(text, missed)
  const list = lost.length > 0 && (
    <ul className="missed-words">
      {lost.map((r) => (
        <li key={r.from}><button type="button" lang="ja" data-tip="Hear the original, then yours" onClick={() => { c.pickWords(r); void c.hearWords('both', r) }}>{pickText(text, r)}</button></li>
      ))}
    </ul>
  )
  return (
    <section className="missed-note" aria-label="What you missed" role="status">
      {done ? (
        <>
          <h3>{!done.text ? 'Whisper heard no words' : lost.length ? <>You caught <b>{all - missed.size}</b> of {all} words</> : 'You caught every word'}</h3>
          {done.text && list}
          {done.text && lost.length > 0 && <p>Heard: <span lang="ja">{done.parts.map((p, i) => (p.ok ? <span key={i}>{p.text}</span> : <mark key={i}>{p.text}</mark>))}</span></p>}
          <small>{done.same < OTHER_WORDS ? 'This sounds like other words than the line, so the score may not mean much.' : 'Whisper guesses at unclear words, so trust your ear if it disagrees.'}</small>
        </>
      ) : (
        <>
          <h3>{lost.length ? 'Not found in your recording' : 'Did you catch every word?'}</h3>
          {list}
          <p>Read the line, then click any word to hear the original and yours.</p>
          {(!ready || !checking) && <small>Whisper can point out the words you missed.<Button variant="plain" onClick={() => go({ name: 'settings', section: 'whisper' })}>{ready ? 'Turn it on' : 'Set it up'}</Button></small>}
        </>
      )}
    </section>
  )
}
