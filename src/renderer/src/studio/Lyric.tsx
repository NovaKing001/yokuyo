import { useEffect, useMemo, useRef } from 'react'
import { EyeOff, PencilLine, Scissors, SquareStack } from 'lucide-react'
import type { TextToken } from '@shared/types'
import { engine } from '@/lib/engine'
import { lineIpa } from '@/lib/ipa'
import { partMorae } from '@/lib/kana'
import { PatternName } from '@/components/PatternName'
import { IconButton } from '@/components/ui'
import { AddToList } from '@/playlist/AddToList'
import { useApp } from '@/store/app'
import { useFurigana } from '@/known/furigana'
import { useKnown } from '@/known/marks'
import { PATTERNS, moraPatterns, wordPatterns } from '@/lib/patterns'
import { inRange, pickMorae } from '@/lib/wordgraph'
import { useController, useStudio } from './context'
import { isStill, useWholeLine, useWordPicking } from './WordPick'
import { HiddenLine, useHidden, useMissed } from './ByEar'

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
export function Lyric({ onEdit, onSplit }: { onEdit?: () => void; onSplit?: () => void }) {
  const c = useController()
  const { showFurigana, showRomaji, showIpa, showAccent, showTranslation, hideText } = useApp((s) => s.settings)
  const anki = useApp((s) => s.settings.anki.enabled)
  const cue = useStudio((s) => s.cues[s.index])
  const index = useStudio((s) => s.index)
  const line = useWholeLine()
  const { pick, word } = useWordPicking()
  const phase = useStudio((s) => s.phase)
  const hearing = useStudio((s) => s.hearing)
  useStudio((s) => s.translations)
  const hidden = useHidden()
  const missed = useMissed()
  const box = useRef<HTMLParagraphElement>(null)
  const text = line?.text
  const romaji = useMemo(() => (showRomaji && text ? text.tokens.map((t) => (t.reading ? engine.toRomaji(t.reading) : '')).filter(Boolean).join(' ') : ''), [showRomaji, text])

  const ipa = useMemo(() => (showIpa && text ? lineIpa(text) : ''), [showIpa, text])

  const known = useKnown(text)
  const furigana = useFurigana(text)
  const words = useMemo(() => (showAccent && text ? wordPatterns(text) : []), [showAccent, text])
  const colors = useMemo(() => (text ? moraPatterns(text, words) : []), [text, words])

  useEffect(() => {
    let raf = 0
    const parts = [...(box.current?.querySelectorAll<HTMLElement>('[data-from]') ?? [])]
    const paint = () => {
      raf = 0
      const head = c.playhead()
      const { timings = [], text: words } = c.wholeLine() ?? {}
      // Only the picked words are sung when only they are heard or said.
      const own = c.s.pick && words && (c.s.hearing || !isStill(c.s.phase)) ? pickMorae(words, c.s.pick) : null
      const on = head !== null && (c.s.playing || c.s.phase === 'recording' || c.s.hearing !== null)
      for (const el of parts) {
        const from = +el.dataset.from!
        const count = +el.dataset.count!
        const a = timings[from]
        const b = timings[from + count - 1]
        const p = on && a && b && (!own || (from >= own.from && from < own.from + own.count)) ? Math.min(1, Math.max(0, (head - a.start) / Math.max(0.01, b.end - a.start))) : 0
        el.style.setProperty('--p', `${(p * 100).toFixed(1)}%`)
      }
      if (c.animating()) raf = requestAnimationFrame(paint)
    }
    const kick = () => { raf ||= requestAnimationFrame(paint) }
    kick()
    const off = c.store.subscribe(kick)
    return () => { cancelAnimationFrame(raf); off() }
  }, [c, text, showFurigana, showAccent, hidden])

  if (!cue) return <div className="lyric" />
  if (hidden) return <HiddenLine cue={cue} />
  const translation = showTranslation ? c.translationFor(cue) : ''
  const chars = [...cue.text].length
  const size = chars > 44 ? 'long' : chars > 24 ? 'medium' : 'short'
  const picked = (tok: TextToken) => {
    const i = text!.tokens.indexOf(tok)
    // Marks at either end of the pick are not part of what is said.
    if (!pick || !inRange(pick, i) || (!tok.moraCount && (i === pick.from || i === pick.to))) return ''
    return `is-picked ${i === pick.from ? 'is-first' : ''} ${i === pick.to ? 'is-last' : ''}`
  }
  const yours = phase === 'recording' || hearing === 'yours' || hearing === 'corrected'
  return (
    <div className={`lyric lyric-${size} ${yours ? 'is-yours' : ''} ${showAccent ? 'has-accent' : ''} ${showFurigana ? 'has-furigana' : ''}`}>
      {cue.text.trim() ? (
        <p className="lyric-line" lang="ja" ref={box} data-scan="shift" data-scan-cue={cue.id}>
          {text ? wordGroups(text.tokens).map((group, gi) => (
            <span key={gi} className="token">
              {group.map((tok, ti) => (tok.moraCount ? (
                <button key={ti} {...word(text.tokens.indexOf(tok))} data-known={known[text.tokens.indexOf(tok)]} className={`word ${picked(tok)} ${missed?.has(text.tokens.indexOf(tok)) ? 'is-lost' : ''}`} aria-label={tok.surface}>{partMorae(tok).map(({ part, from, count }, pi) => (
                <ruby key={pi} className="part" data-from={from} data-count={count}>
                  <span className="base">{part.text}</span>
                  {showFurigana && <rt>{(furigana[text.tokens.indexOf(tok)] && part.ruby) || '\u00a0'}</rt>}
                  {showAccent && (
                    <span className="accent" aria-hidden>
                      {text.morae.slice(from, from + count).map((m, i) => <i key={i} className={`${m.high ? 'hi' : ''} ${m.dropAfter ? 'drop' : ''} ${colors[from + i] ? `pat-${colors[from + i]}` : ''}`} />)}
                    </span>
                  )}
                </ruby>
              ))}</button>) : <span key={ti} className={`punct ${picked(tok)}`}>{tok.surface}</span>))}
            </span>
          )) : cue.text}
          <span className="lyric-tools">
          {onEdit && <IconButton className="lyric-edit" label="Edit this line" shortcut="edit" onClick={onEdit}><PencilLine size={18} /></IconButton>}
          {onSplit && <IconButton className="lyric-edit" label="Split this line" shortcut="split" onClick={onSplit}><Scissors size={18} /></IconButton>}
          {onEdit && !pick && <AddToList className="lyric-edit" />}
          {onEdit && anki && <IconButton className="lyric-edit" label="Anki card for this line" shortcut="ankiLine" onClick={() => void c.card().catch(useApp.getState().fail)}><SquareStack size={18} /></IconButton>}
          {hideText && isStill(phase) && <IconButton className="lyric-edit" label="Hide this line again" onClick={() => c.hideAgain(cue.id)}><EyeOff size={18} /></IconButton>}
          </span>
        </p>
      ) : (
        <p className="lyric-line lyric-untitled">Phrase {index + 1}{onEdit && <button type="button" className="btn btn-plain" onClick={onEdit}>Write down what you hear</button>}</p>
      )}
      {words.length > 0 && <p className="lyric-patterns">{PATTERNS.filter((p) => words.some((w) => w.pattern === p.id)).map((p) => <PatternName key={p.id} id={p.id} />)}</p>}
      {romaji && <p className="lyric-romaji">{romaji}</p>}
      {ipa && <p className="lyric-ipa ipa" lang="ja-fonipa">[{ipa}]</p>}
      {translation && <p className="lyric-translation">{translation}</p>}
    </div>
  )
}
