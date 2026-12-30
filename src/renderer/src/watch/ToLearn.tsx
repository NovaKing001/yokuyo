import { useEffect, useMemo, useRef, useState } from 'react'
import { SquareStack, X } from 'lucide-react'
import { ankiReady, useMining } from '@/anki/mine'
import { Button, IconButton } from '@/components/ui'
import { useKana, useKnownWords } from '@/known/marks'
import { plural } from '@/lib/format'
import { toLearn } from '@/learn/list'
import { videoSource, type WordSource } from '@/learn/source'
import { useApp } from '@/store/app'
import { useWatch, useWatcher } from './context'

/** After a mark or a card, in ms, so that several in a row are one change. */
const SETTLE = 700

/** How many words this video has to learn, counted in the background. 0 while Anki or Known words is off, and until it is known. */
export function useToLearn(): { source: WordSource; count: number } {
  const c = useWatcher()
  const cues = useWatch((s) => s.cues)
  const on = useApp((s) => s.settings.anki.enabled && s.settings.knownWords)
  const skip = useApp((s) => s.settings.knownSkipMissing)
  const dictionaries = useApp((s) => s.dictionaries)
  const levels = useKnownWords((s) => s.words)
  const { changes, waiting } = useMining()
  const source = useMemo(() => videoSource(c.mediaId, cues, (cue) => c.translationFor(cue)), [c, cues])
  const [found, setFound] = useState<{ source: WordSource; count: number } | null>(null)
  useKana(on)
  useEffect(() => {
    if (!on || !levels || !cues.length) return setFound(null)
    let live = true
    const timer = setTimeout(() => {
      // Nobody asked for this, so a failure isn't worth a message; the window says it when it is opened.
      source.words(() => live).then((w) => w && toLearn(w)).then((l) => { if (live && l) setFound({ source, count: l.length }) }, (e: unknown) => console.error('The words of this video could not be counted', e))
    }, SETTLE)
    return () => { live = false; clearTimeout(timer) }
  }, [on, levels, cues, source, skip, dictionaries, changes, waiting])
  return { source, count: on && found?.source === source ? found.count : 0 }
}

/** On top of the list of lines. */
export function ToLearnLine({ count, make }: { count: number; make: () => void }) {
  if (!count) return null
  return <div className="watch-learn"><strong>{plural(count, 'word')} to learn</strong><Button variant="plain" onClick={() => { if (ankiReady()) make() }}><SquareStack size={17} aria-hidden />Make Anki cards</Button></div>
}

/** Whether the card at the end is there: once each time the video is watched to its end, until it is closed or the video plays on. */
export function useEndCard(count: number): { shown: boolean; close: () => void; again: () => void } {
  const c = useWatcher()
  const on = useApp((s) => s.settings.watchEndCards)
  const ended = useWatch((s) => s.ended)
  const [seen, setSeen] = useState(false)
  const shown = on && ended && !seen && count > 0
  const was = useRef(false)
  useEffect(() => { if (was.current && !ended) setSeen(true); was.current = shown }, [shown, ended])
  return { shown, close: () => setSeen(true), again: () => { was.current = false; setSeen(false); c.again() } }
}
export function EndCard({ count, close, again, make }: { count: number; close: () => void; again: () => void; make: () => void }) {
  return (
    <div className="watch-end">
      <section aria-label="Words to learn">
        <IconButton label="Close" keys="Esc" onClick={close}><X size={20} /></IconButton>
        <h2>{plural(count, 'word')} to learn in this video</h2>
        <p className="quiet">{count === 1 ? 'It has no card yet.' : 'None of them has a card yet. The most common ones come first.'}</p>
        <div className="row">
          <Button variant="solid" onClick={() => { if (ankiReady()) { close(); make() } }}><SquareStack size={17} aria-hidden />Make Anki cards</Button>
          <Button onClick={again}>Watch it again</Button>
        </div>
      </section>
    </div>
  )
}
