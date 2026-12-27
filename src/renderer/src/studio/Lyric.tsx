import { useEffect, useMemo, useRef } from 'react'
import { PencilLine } from 'lucide-react'
import type { TextToken } from '@shared/types'
import { engine } from '@/lib/engine'
import { partMorae } from '@/lib/kana'
import { IconButton } from '@/components/ui'
import { useApp } from '@/store/app'
import { useController, useStudio } from './context'

/** Words that must not be torn apart at the end of a row: closing marks stay with the word before, opening ones with the word after. */
export function wordGroups(tokens: TextToken[]): TextToken[][] {
  const out: TextToken[][] = []
  let open = false
  for (const t of tokens) {
    const opening = /^[「『（(【［〈《“]+$/.test(t.surface)
    if (out.length && (open || (!t.moraCount && !opening && t.surface.trim()))) out[out.length - 1].push(t)
    else out.push([t])
    open = opening
  }
  return out
}

/** The line in large type: furigana, dictionary accent, and a fill that follows the voice. */
export function Lyric({ onEdit }: { onEdit: () => void }) {
  const c = useController()
  const { showFurigana, showRomaji, showAccent, showTranslation } = useApp((s) => s.settings)
  const cue = useStudio((s) => s.cues[s.index])
  const index = useStudio((s) => s.index)
  const line = useStudio((s) => s.line)
  const phase = useStudio((s) => s.phase)
  const hearing = useStudio((s) => s.hearing)
  useStudio((s) => s.translations)
  const box = useRef<HTMLParagraphElement>(null)
  const text = line?.text
  const romaji = useMemo(() => (showRomaji && text ? text.tokens.map((t) => (t.reading ? engine.toRomaji(t.reading) : '')).filter(Boolean).join(' ') : ''), [showRomaji, text])

  useEffect(() => {
    let raf = 0
    const parts = [...(box.current?.querySelectorAll<HTMLElement>('[data-from]') ?? [])]
    const paint = () => {
      raf = 0
      const head = c.playhead()
      const { timings = [] } = c.s.line ?? {}
      const on = head !== null && (c.s.playing || c.s.phase === 'recording' || c.s.hearing !== null)
      for (const el of parts) {
        const from = +el.dataset.from!
        const count = +el.dataset.count!
        const a = timings[from]
        const b = timings[from + count - 1]
        const p = on && a && b ? Math.min(1, Math.max(0, (head - a.start) / Math.max(0.01, b.end - a.start))) : 0
        el.style.setProperty('--p', `${(p * 100).toFixed(1)}%`)
      }
      if (c.animating()) raf = requestAnimationFrame(paint)
    }
    const kick = () => { raf ||= requestAnimationFrame(paint) }
    kick()
    const off = c.store.subscribe(kick)
    return () => { cancelAnimationFrame(raf); off() }
  }, [c, text, showFurigana, showAccent])

  if (!cue) return <div className="lyric" />
  const translation = showTranslation ? c.translationFor(cue) : ''
  const chars = [...cue.text].length
  const size = chars > 44 ? 'long' : chars > 24 ? 'medium' : 'short'
  const yours = phase === 'recording' || hearing === 'yours'
  return (
    <div className={`lyric lyric-${size} ${yours ? 'is-yours' : ''} ${showAccent ? 'has-accent' : ''} ${showFurigana ? 'has-furigana' : ''}`}>
      {cue.text.trim() ? (
        <p className="lyric-line" lang="ja" ref={box}>
          {text ? wordGroups(text.tokens).map((group, gi) => (
            <span key={gi} className="token">
              {group.map((tok, ti) => (tok.moraCount ? partMorae(tok).map(({ part, from, count }, pi) => (
                <ruby key={`${ti}.${pi}`} className="part" data-from={from} data-count={count}>
                  <span className="base">{part.text}</span>
                  {showFurigana && <rt>{part.ruby ?? '\u00a0'}</rt>}
                  {showAccent && (
                    <span className="accent" aria-hidden>
                      {text.morae.slice(from, from + count).map((m, i) => <i key={i} className={`${m.high ? 'hi' : ''} ${m.dropAfter ? 'drop' : ''}`} />)}
                    </span>
                  )}
                </ruby>
              )) : <span key={ti} className="punct">{tok.surface}</span>))}
            </span>
          )) : cue.text}
          <IconButton className="lyric-edit" label="Edit this line" keys="E" onClick={onEdit}><PencilLine size={18} /></IconButton>
        </p>
      ) : (
        <p className="lyric-line lyric-untitled">Phrase {index + 1}<button type="button" className="btn btn-plain" onClick={onEdit}>Write down what you hear</button></p>
      )}
      {romaji && <p className="lyric-romaji">{romaji}</p>}
      {translation && <p className="lyric-translation">{translation}</p>}
    </div>
  )
}
