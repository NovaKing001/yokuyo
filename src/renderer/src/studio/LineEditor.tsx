import { useMemo, useRef, useState } from 'react'
import { Merge, Minus, Play, Plus, Split, Trash2 } from 'lucide-react'
import type { Cue, LineText, MoraTiming } from '@shared/types'
import { Button, Dialog, IconButton } from '@/components/ui'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'
import { pickTrack } from './controller'

const uid = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** Joins line i with the one after it. */
export function mergeCues(cues: Cue[], i: number): Cue[] {
  const a = cues[i]
  const b = cues[i + 1]
  if (!a || !b) return cues
  const words = a.words && b.words ? [...a.words, ...b.words] : undefined
  const joined: Cue = { id: uid(), start: a.start, end: Math.max(a.end, b.end), text: `${a.text}${/[a-z0-9]$/i.test(a.text) ? ' ' : ''}${b.text}`, ...(words && { words }) }
  return [...cues.slice(0, i), joined, ...cues.slice(i + 2)]
}
/** Cuts line i in two at a character, or in the middle when there is no text. */
export function splitCue(cues: Cue[], i: number, char: number, at: number): Cue[] {
  const c = cues[i]
  const t = Math.min(c.end - 0.1, Math.max(c.start + 0.1, at))
  const words = (keep: (s: number) => boolean) => (c.words ? { words: c.words.filter((w) => keep((w.start + w.end) / 2)) } : {})
  return [
    ...cues.slice(0, i),
    { id: uid(), start: c.start, end: t, text: c.text.slice(0, char).trim(), ...words((s) => s < t) },
    { id: uid(), start: t, end: c.end, text: c.text.slice(char).trim(), ...words((s) => s >= t) },
    ...cues.slice(i + 1),
  ]
}
/** When the voice reaches a character of the line. */
export function timeOfChar(cue: Cue, char: number, text: LineText | null, timings: MoraTiming[]): number {
  if (text && timings.length) {
    let seen = 0
    for (const t of text.tokens) {
      if (seen + t.surface.length > char && t.moraCount) {
        const inside = Math.min(t.moraCount - 1, Math.floor(((char - seen) / t.surface.length) * t.moraCount))
        const m = timings[t.moraStart + inside]
        if (m) return m.start
      }
      seen += t.surface.length
    }
  }
  return cue.start + (cue.end - cue.start) * (char / Math.max(1, cue.text.length))
}

export function LineEditor({ onClose }: { onClose: () => void }) {
  const c = useController()
  const fail = useApp((s) => s.fail)
  // The line stays the one it was opened for, even if something else moves on behind it.
  const [index] = useState(() => c.s.index)
  const [cues] = useState(() => c.s.cues)
  const [trackId] = useState(() => c.s.item && pickTrack(c.s.item)?.id)
  const cue = cues[index]
  const line = useStudio((s) => s.line)
  const [text, setText] = useState(cue.text)
  const [start, setStart] = useState(cue.start)
  const [end, setEnd] = useState(cue.end)
  const [busy, setBusy] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const edited = useMemo(() => {
    const changed = text !== cue.text || start !== cue.start || end !== cue.end
    return { changed, cue: { ...cue, text, start, end, ...(text !== cue.text ? { words: undefined, said: undefined } : {}) } as Cue }
  }, [cue, text, start, end])
  const save = async (next: Cue[], at = start) => {
    setBusy(true)
    try { await c.saveCues([...next].sort((a, b) => a.start - b.start), at + 0.01, trackId ?? undefined); onClose() } catch (e) { fail(e); setBusy(false) }
  }
  const withEdit = () => cues.map((q, i) => (i === index ? edited.cue : q))
  const nudge = (label: string, value: number, set: (v: number) => void, lo: number, hi: number) => (
    <div className="nudge">
      <span className="field-label">{label}</span>
      <IconButton label={`${label} 50 ms earlier`} onClick={() => set(Math.max(lo, +(value - 0.05).toFixed(3)))}><Minus size={17} /></IconButton>
      <output>{value.toFixed(2)} s</output>
      <IconButton label={`${label} 50 ms later`} onClick={() => set(Math.min(hi, +(value + 0.05).toFixed(3)))}><Plus size={17} /></IconButton>
    </div>
  )
  return (
    <Dialog title="Edit this line" onClose={onClose} className="edit-dialog" footer={
      <><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!edited.changed || busy} onClick={() => save(withEdit())}>Save line</Button></>
    }>
      <label className="field"><span className="field-label">What is said</span>
        <textarea ref={area} data-autofocus lang="ja" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type what you hear" /></label>
      <div className="row">
        {nudge('Starts', start, setStart, 0, end - 0.2)}
        {nudge('Ends', end, setEnd, start + 0.2, c.s.item?.durationSec ?? Infinity)}
        <Button onClick={() => { c.media.currentTime = start; void c.preview(start, end) }}><Play size={16} aria-hidden />Hear it</Button>
      </div>
      <div className="edit-tools">
        <Button disabled={busy || index >= cues.length - 1} onClick={() => save(mergeCues(withEdit(), index))}><Merge size={17} aria-hidden />Join with next line</Button>
        <Button disabled={busy || end - start < 0.4} onClick={() => {
          const el = area.current!
          const middle = !text || el.selectionStart <= 0 || el.selectionStart >= text.length
          const char = middle ? Math.round(text.length / 2) : el.selectionStart
          const same = line?.cue.id === cue.id && text === cue.text
          const at = text ? timeOfChar(edited.cue, char, same ? line.text : null, same ? line.timings : []) : (start + end) / 2
          void save(splitCue(withEdit(), index, char, at))
        }}><Split size={17} aria-hidden />Split at the cursor</Button>
        <Button disabled={busy || cues.length < 2} onClick={() => save(cues.filter((_, i) => i !== index))}><Trash2 size={17} aria-hidden />Remove line</Button>
      </div>
      <p className="quiet">Changes are kept in a track of their own. Your original subtitles stay as they are.</p>
    </Dialog>
  )
}
