import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ArrowLeft, Merge, Minus, Play, Plus, Scissors, Trash2 } from 'lucide-react'
import type { Cue } from '@shared/types'
import { Button, Dialog, IconButton } from '@/components/ui'
import { canCut, charsOf, cutsAround, knownAgain, mergeCues, oneRow, splitCue, type Cut, type Sounds } from '@/lib/lines'
import { useApp } from '@/store/app'
import { useController } from './context'
import { keepsEdits, pickTrack } from './controller'

const NUDGE = 0.05

/** The text with a place to cut between any two characters, and the lines that come out of it. */
function Splitter({ cue, cuts, setCuts, sounds }: { cue: Cue; cuts: Cut[]; setCuts: (cuts: Cut[]) => void; sounds: Sounds }) {
  const c = useController()
  const row = oneRow(cue.text)
  const [tab, setTab] = useState<number | null>(null)
  const chars = useMemo(() => {
    let at = 0
    return [...row].map((ch) => { const from = at; at += ch.length; return { ch, from } })
  }, [row])
  const places = useMemo(() => chars.filter((x) => canCut(row, x.from)).map((x) => x.from), [chars, row])
  const lines = useMemo(() => splitCue(cue, cuts, sounds), [cue, cuts, sounds])
  const toggle = (char: number) => setCuts(cuts.some((x) => x.char === char) ? cuts.filter((x) => x.char !== char) : [...cuts, { char, by: 0 }].sort((a, b) => a.char - b.char))
  const move = (i: number, by: number) => setCuts(cuts.map((x, k) => (k === i ? { ...x, by: +(x.by + by).toFixed(3) } : x)))
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.cut')]
    all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus()
  }
  const hear = (line: Cue) => void c.preview(line.start, line.end)
  return (
    <>
      {row.trim() ? (
        <div>
          <p className="cut-text" lang="ja" role="group" aria-label="Where to split" onKeyDown={onKeyDown}>
            {chars.map(({ ch, from }) => (
              <Fragment key={from}>
                {places.includes(from) && (
                  <button type="button" className="cut" aria-pressed={cuts.some((x) => x.char === from)} aria-label={`Split between ${row.slice(0, from).at(-1)} and ${ch}`}
                    tabIndex={(tab ?? places[0]) === from ? 0 : -1} onFocus={() => setTab(from)} onClick={() => toggle(from)} />
                )}
                <span>{ch}</span>
              </Fragment>
            ))}
          </p>
          <p className="quiet">Click between two characters to split there. Click again to take it back.</p>
        </div>
      ) : <p className="quiet">This line has no text yet, so it is split in the middle. Move the split to where the next phrase starts.</p>}
      <ol className="cut-lines" aria-label="Lines after splitting">
        {lines.map((line, i) => (
          <li key={i}>
            <IconButton label={`Hear line ${i + 1}`} onClick={() => hear(line)}><Play size={16} /></IconButton>
            <span className="cut-line" lang="ja">{line.text || `Part ${i + 1}`}</span>
            {i > 0 ? (
              <div className="nudge">
                <span className="field-label">Starts</span>
                <IconButton label={`Start line ${i + 1} 50 ms earlier`} disabled={line.start - lines[i - 1].start < 0.2} onClick={() => move(i - 1, -NUDGE)}><Minus size={17} /></IconButton>
                <output>{line.start.toFixed(2)} s</output>
                <IconButton label={`Start line ${i + 1} 50 ms later`} disabled={line.end - line.start < 0.2} onClick={() => move(i - 1, NUDGE)}><Plus size={17} /></IconButton>
              </div>
            ) : <span className="time">{(line.end - line.start).toFixed(1)} s long</span>}
          </li>
        ))}
      </ol>
    </>
  )
}

/** `split`: opens with the scissors out, and with the picked words cut free. */
export function LineEditor({ split = false, onClose }: { split?: boolean; onClose: () => void }) {
  const c = useController()
  const fail = useApp((s) => s.fail)
  // The line stays the one it was opened for, even if something else moves on behind it.
  const [index] = useState(() => c.s.index)
  const [cues] = useState(() => c.s.cues)
  const [track] = useState(() => c.s.item && pickTrack(c.s.item))
  const cue = cues[index]
  const [text, setText] = useState(cue.text)
  const [start, setStart] = useState(cue.start)
  const [end, setEnd] = useState(cue.end)
  const [busy, setBusy] = useState(false)
  const [cutting, setCutting] = useState(split)
  const [picked] = useState(() => {
    const words = c.wholeLine()?.text
    return split && c.s.pick && words ? charsOf(words, c.s.pick) : null
  })
  const [cuts, setCuts] = useState<Cut[]>(() => (!split ? [] : !cue.text.trim() ? [{ char: 0, by: 0 }] : picked ? cutsAround(oneRow(cue.text), ...picked) : []))
  const [sounds, setSounds] = useState<Sounds | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const edited = useMemo(() => {
    const changed = text !== cue.text || start !== cue.start || end !== cue.end
    return { changed, cue: { ...cue, text, start, end, ...(text !== cue.text ? { words: undefined, said: undefined } : {}) } as Cue }
  }, [cue, text, start, end])

  // Where each kana is, in the line as it reads now
  useEffect(() => {
    if (!cutting) return
    let over = false
    setSounds(null)
    c.readCue(edited.cue).catch((e: unknown) => { console.error(e); return null }).then((line) => { if (!over) setSounds(line ?? { text: null, timings: [] }) })
    return () => { over = true }
  }, [c, cutting, edited])

  const save = async (next: Cue[], done: string, at = start) => {
    setBusy(true)
    try { await c.saveCues([...knownAgain(next, cues, c.s.history)].sort((a, b) => a.start - b.start), at + 0.01, track?.id, done); onClose() } catch (e) { fail(e); setBusy(false) }
  }
  const withEdit = () => cues.map((q, i) => (i === index ? edited.cue : q))
  const saveSplit = () => {
    const lines = splitCue(edited.cue, cuts, sounds!)
    // Go on with the words that were picked, now that they are a line.
    const first = picked && picked[0] > 0 && lines.length > 1 ? Math.max(0, cuts.filter((x) => x.char <= picked[0]).length) : 0
    void save(withEdit().flatMap((q, i) => (i === index ? lines : [q])), `Split into ${lines.length} lines`, lines[first].start)
  }
  const openSplit = () => {
    const el = area.current
    const row = oneRow(text)
    // What was selected in the text becomes a line; a cursor in the middle of it is one cut.
    setCuts(!row.trim() ? [{ char: 0, by: 0 }] : el && row === text ? cutsAround(row, el.selectionStart, el.selectionEnd) : [])
    setCutting(true)
  }
  const nudge = (label: string, value: number, set: (v: number) => void, lo: number, hi: number) => (
    <div className="nudge">
      <span className="field-label">{label}</span>
      <IconButton label={`${label} 50 ms earlier`} onClick={() => set(Math.max(lo, +(value - NUDGE).toFixed(3)))}><Minus size={17} /></IconButton>
      <output>{value.toFixed(2)} s</output>
      <IconButton label={`${label} 50 ms later`} onClick={() => set(Math.min(hi, +(value + NUDGE).toFixed(3)))}><Plus size={17} /></IconButton>
    </div>
  )
  const note = <p className="quiet">{track && keepsEdits(track) ? 'You can undo this right after saving.' : 'Changes are kept in a track of their own. Your original subtitles stay as they are.'}</p>

  if (cutting) return (
    <Dialog key="split" title="Split this line" onClose={onClose} className="edit-dialog" footer={
      <>
        <Button variant="plain" className="edit-back" onClick={() => setCutting(false)}><ArrowLeft size={17} aria-hidden />Edit text and timing</Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="solid" disabled={!cuts.length || !sounds || busy} onClick={saveSplit}>{cuts.length ? `Split into ${cuts.length + 1} lines` : 'Split'}</Button>
      </>
    }>
      <Splitter cue={edited.cue} cuts={cuts} setCuts={setCuts} sounds={sounds ?? { text: null, timings: [] }} />
      {note}
    </Dialog>
  )
  return (
    <Dialog key="edit" title="Edit this line" onClose={onClose} className="edit-dialog" footer={
      <><Button onClick={onClose}>Cancel</Button><Button variant="solid" disabled={!edited.changed || busy} onClick={() => save(withEdit(), 'Saved the line')}>Save line</Button></>
    }>
      <label className="field"><span className="field-label">What is said</span>
        <textarea ref={area} data-autofocus lang="ja" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type what you hear" /></label>
      <div className="row">
        {nudge('Starts', start, setStart, 0, end - 0.2)}
        {nudge('Ends', end, setEnd, start + 0.2, c.s.item?.durationSec ?? Infinity)}
        <Button onClick={() => { c.media.currentTime = start; void c.preview(start, end) }}><Play size={16} aria-hidden />Hear it</Button>
      </div>
      <div className="edit-tools">
        <Button disabled={busy || end - start < 0.4} onClick={openSplit}><Scissors size={17} aria-hidden />Split this line</Button>
        <Button disabled={busy || index < 1} onClick={() => save(mergeCues(withEdit(), index - 1), 'Joined two lines', cues[index - 1].start)}><Merge size={17} aria-hidden />Join with line before</Button>
        <Button disabled={busy || index >= cues.length - 1} onClick={() => save(mergeCues(withEdit(), index), 'Joined two lines')}><Merge size={17} aria-hidden />Join with next line</Button>
        <Button disabled={busy || cues.length < 2} onClick={() => save(cues.filter((_, i) => i !== index), 'Removed the line')}><Trash2 size={17} aria-hidden />Remove line</Button>
      </div>
      {note}
    </Dialog>
  )
}
