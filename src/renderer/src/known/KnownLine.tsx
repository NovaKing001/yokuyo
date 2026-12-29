import { useEffect, useMemo, useState } from 'react'
import type { Cue, LineText } from '@shared/types'
import { engine } from '@/lib/engine'
import { wordHeads } from '@/lib/known'
import { lineReadings } from '@/lib/readings'
import { useApp } from '@/store/app'
import { useKnown } from './marks'

/** Lines that are kept taken apart: several screens of a list. */
const KEEP = 200
/** A row has to stay this long, in ms, so that nothing is done for those that only fly by. */
const STAY = 80
const done = new Map<string, LineText>()

const flat = (cue: Cue): string => cue.text.replace(/\s*\n\s*/g, ' ')
/** null while it isn't known yet, or not wanted. */
function useLine(cue: Cue, on: boolean): LineText | null {
  const [line, setLine] = useState<{ cue: Cue; text: LineText } | null>(null)
  useEffect(() => {
    const text = flat(cue)
    if (!on || !text.trim()) return setLine(null)
    const readings = lineReadings(cue)
    const key = readings ? `${text}\n${JSON.stringify(readings)}` : text
    const had = done.get(key)
    if (had) return setLine({ cue, text: had })
    let live = true
    const wait = setTimeout(() => {
      // A line that can't be taken apart stays as it is.
      engine.analyzeText(text, true, readings).then((l) => {
        done.set(key, l)
        if (done.size > KEEP) done.delete(done.keys().next().value!)
        if (live) setLine({ cue, text: l })
      }, () => {})
    }, STAY)
    return () => { live = false; clearTimeout(wait) }
  }, [cue, on])
  return on && line?.cue === cue ? line.text : null
}

/** A line in a list, its words marked by how well they are known. `near`: it can be seen, or soon will be. */
export function KnownLine({ cue, near }: { cue: Cue; near: boolean }) {
  const on = useApp((s) => s.settings.knownWords && s.settings.knownInList)
  const text = useLine(cue, on && near)
  const known = useKnown(text)
  const plain = flat(cue)
  const parts = useMemo(() => {
    if (!text || !known.some(Boolean) || text.tokens.map((t) => t.surface).join('') !== plain) return null
    const heads = wordHeads(text)
    const out: { text: string; mark: (typeof known)[number] }[] = []
    text.tokens.forEach((t, i) => {
      const last = out.at(-1)
      if (last && last.mark === known[i] && (!known[i] || heads[i] !== i)) last.text += t.surface
      else out.push({ text: t.surface, mark: known[i] })
    })
    return out
  }, [text, known, plain])
  return parts ? parts.map((p, i) => (p.mark ? <span key={i} data-known={p.mark}>{p.text}</span> : p.text)) : plain
}
